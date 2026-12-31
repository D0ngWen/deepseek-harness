/** Model-facing `arxiv_delegate` tool: run one pipeline role and return its validated JSON result. @module */

import { errorMessage } from '@deepseek-ai/dsh-error'
import { delegationDepthOf, type SubagentResult, type SubagentRuntime } from '@deepseek-ai/dsh-subagent'
import { defineTool, ToolContextUnavailableError, validateJsonSchemaValue, type GenericCallView } from '@deepseek-ai/dsh-tools'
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

/** Resolved delegation settings injected by the plugin configuration. */
export interface ArxivDelegateConfig {
  /** Registered subagent provider used for role agents. */
  readonly provider: string
  /** Maximum `arxiv_delegate` activations for one parent review session. */
  readonly maxCalls: number
  /** Wall-clock budget for one parent review session in minutes, measured from its first delegation. */
  readonly timeBudgetMinutes: number
}

interface CallBudget {
  calls: number
  readonly firstCallAt: number
}

function presentCall(args: { role: string; task: string; label?: string }): GenericCallView {
  return { card: 'generic', title: `Run arXiv ${args.role} role`, kind: 'execute', rawInput: args }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function budgetExhausted(detail: string): ArxivReviewError {
  return new ArxivReviewError(
    `arXiv review budget exhausted: ${detail}. Stop delegating and report any remaining unresolved issues truthfully; `
    + 'never report the review as passing while blocking issues remain.',
    'ARXIV_REVIEW_BUDGET_EXHAUSTED',
  )
}

function reserveCall(budgets: Map<string, CallBudget>, sessionId: string, config: ArxivDelegateConfig): void {
  const now = Date.now()
  const state = budgets.get(sessionId)
  if (state === undefined) {
    budgets.set(sessionId, { calls: 1, firstCallAt: now })
    return
  }
  if (state.calls >= config.maxCalls) {
    throw budgetExhausted(`the ${String(config.maxCalls)}-call budget is exhausted`)
  }
  if (now - state.firstCallAt >= config.timeBudgetMinutes * 60_000) {
    throw budgetExhausted(`the ${String(config.timeBudgetMinutes)}-minute wall-clock budget is exhausted`)
  }
  state.calls += 1
}

function parseRoleOutput(output: SubagentResult['output']): unknown {
  const text = output
    .flatMap(block => block.type === 'text' ? [block.text] : [])
    .join('')
    .trim()
  if (text.length === 0) {
    throw new ArxivReviewError(
      'The role returned no JSON text.',
      'ARXIV_REVIEW_ROLE_FAILED',
    )
  }
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(text)
  const candidate = fenced?.[1]?.trim() ?? text
  try {
    return JSON.parse(candidate) as unknown
  } catch (error) {
    throw new ArxivReviewError(
      `The role output is not valid JSON: ${errorMessage(error)}.`,
      'ARXIV_REVIEW_ROLE_FAILED',
    )
  }
}

function validateRoleResult(role: ArxivRole, output: SubagentResult['output']): unknown {
  const parsed = parseRoleOutput(output)
  if (role.name === 'analyst') {
    const violation = analystCardViolation(parsed)
    if (violation !== undefined) {
      throw new ArxivReviewError(
        `The analyst role returned an invalid paper card: ${violation}.`,
        'ARXIV_REVIEW_ROLE_FAILED',
      )
    }
  }
  const violations = validateJsonSchemaValue(role.outputSchema, parsed)
  if (violations.length > 0) {
    throw new ArxivReviewError(
      `The ${role.name} role returned JSON that does not match its output schema: ${violations[0]}.`,
      'ARXIV_REVIEW_ROLE_FAILED',
    )
  }
  return parsed
}

function isNonEmptyArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0
}

function analystCardViolation(structured: unknown): string | undefined {
  if (!isRecord(structured)) return 'the result is not a JSON object'
  const qualityScore = structured['qualityScore']
  if (typeof qualityScore !== 'number' || !Number.isFinite(qualityScore) || qualityScore < 0 || qualityScore > 10) {
    return `qualityScore must be a number from 0 to 10, received ${String(qualityScore)}`
  }
  const evidence = structured['evidence']
  if (!isNonEmptyArray(evidence)) return 'evidence must be a non-empty array'
  for (let index = 0; index < evidence.length; index += 1) {
    const entry = evidence[index]
    if (!isRecord(entry)) return `evidence[${index}] is not a JSON object`
    if (entry['source'] !== 'abstract') return `evidence[${index}].source must be "abstract"`
    const confidence = entry['confidence']
    if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
      return `evidence[${index}].confidence must be a number from 0 to 1, received ${String(confidence)}`
    }
  }
  return undefined
}

/**
 * Build the model-facing `arxiv_delegate` tool.
 * @param subagents - subagent runtime that starts the role agent.
 * @param config - resolved provider and call/time budget guardrails for one parent review session.
 * @returns a registry-ready tool that returns the role's structured result as JSON text.
 */
export function createArxivDelegateTool(
  subagents: Pick<SubagentRuntime, 'startActivation'>,
  config: ArxivDelegateConfig,
) {
  const budgets = new Map<string, CallBudget>()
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
          'ARXIV_REVIEW_ROLE_FAILED',
        )
      }
      const role = ROLE_BY_NAME.get(args.role)
      if (role === undefined) {
        throw new ArxivReviewError(`Unknown arXiv review role "${args.role}".`, 'ARXIV_REVIEW_INVALID_ARGUMENT')
      }
      reserveCall(budgets, parent.session.id, config)
      const prompt = args.task
        + '\n\nReturn only one JSON value that conforms to this JSON Schema, with no surrounding prose or code fences:\n'
        + JSON.stringify(role.outputSchema)
      const activation = await subagents.startActivation({
        provider: config.provider,
        label: args.label ?? `arXiv ${role.name}`,
        parent,
        agentPreset: role.presetId,
        prompt: [{ type: 'text', text: prompt }],
        signal: exec.signal,
        delivery: 'caller',
      })
      try {
        const result = await activation.result
        if (result.stopReason !== 'completed') {
          const detail = result.diagnostic === undefined ? result.stopReason : `${result.stopReason}: ${result.diagnostic}`
          throw new ArxivReviewError(
            `The ${role.name} role did not complete (${detail}).`,
            'ARXIV_REVIEW_ROLE_FAILED',
          )
        }
        const parsed = validateRoleResult(role, result.output)
        return JSON.stringify(parsed)
      } finally {
        await activation.dispose()
      }
    },
    presentCall,
  })
}
