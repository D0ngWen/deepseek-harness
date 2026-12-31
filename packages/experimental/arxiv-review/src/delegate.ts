/** Model-facing `arxiv_delegate` tool: run one pipeline role with its structured output schema. @module */

import { delegationDepthOf, type SubagentRuntime } from '@deepseek-ai/dsh-subagent'
import { defineTool, ToolContextUnavailableError, type GenericCallView } from '@deepseek-ai/dsh-tools'
import { ArxivReviewError } from './error.ts'
import { ARXIV_ROLES, type ArxivRole, type ArxivRoleName } from './presets.ts'

const ROLE_BY_NAME = new Map<ArxivRoleName, ArxivRole>(ARXIV_ROLES.map(role => [role.name, role]))

const DELEGATE_DESCRIPTION =
  'Run one role of the arXiv literature review pipeline in its own context and return its structured result. '
  + 'The role does not share this conversation, so include all input data it needs in the task. '
  + 'Roles: retriever finds candidate papers; analyst produces one paper card; synthesizer produces the review draft '
  + 'and theme-method-time matrix; reviewer audits the review and returns blocking and non-blocking issues.'

const PARAMETERS = {
  role: {
    type: 'string',
    required: true,
    enum: ARXIV_ROLES.map(role => role.name),
    description: 'Pipeline role to run.',
  },
  task: {
    type: 'string',
    required: true,
    description: 'Complete, self-contained task for the role, including every input it needs.',
  },
  label: {
    type: 'string',
    description: 'Optional short label for this role run, for display.',
  },
} as const

function presentCall(args: { role: string; task: string; label?: string }): GenericCallView {
  return { card: 'generic', title: `Run arXiv ${args.role} role`, kind: 'execute', rawInput: args }
}

/**
 * Build the model-facing `arxiv_delegate` tool.
 * @param subagents - subagent runtime that starts the role agent.
 * @param provider - registered subagent provider used for role agents.
 * @returns a registry-ready tool that returns the role's structured result as JSON text.
 */
export function createArxivDelegateTool(subagents: Pick<SubagentRuntime, 'startActivation'>, provider: string) {
  return defineTool({
    name: 'arxiv_delegate',
    host: 'independent',
    description: DELEGATE_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const parent = exec.agent
      if (parent === undefined) {
        throw new ToolContextUnavailableError('arxiv_delegate requires a calling agent (exec.agent was undefined)')
      }
      if (delegationDepthOf(parent) > 0) {
        throw new ArxivReviewError(
          'A delegated role agent cannot start another arXiv review role.',
          'ARXIV_REVIEW_INVALID_ARGUMENT',
        )
      }
      const role = ROLE_BY_NAME.get(args.role)
      if (role === undefined) {
        throw new ArxivReviewError(`Unknown arXiv review role "${args.role}".`, 'ARXIV_REVIEW_INVALID_ARGUMENT')
      }
      const activation = await subagents.startActivation({
        provider,
        label: args.label ?? `arXiv ${role.name}`,
        parent,
        agentPreset: role.presetId,
        outputSchema: role.outputSchema,
        prompt: [{ type: 'text', text: args.task }],
        signal: exec.signal,
        delivery: 'caller',
      })
      try {
        const result = await activation.result
        if (result.stopReason !== 'completed' || result.structured === undefined) {
          const detail = result.diagnostic === undefined ? result.stopReason : `${result.stopReason}: ${result.diagnostic}`
          throw new ArxivReviewError(
            `The ${role.name} role did not return a structured result (${detail}).`,
            'ARXIV_REVIEW_ROLE_FAILED',
          )
        }
        return JSON.stringify(result.structured)
      } finally {
        await activation.dispose()
      }
    },
    presentCall,
  })
}
