import type { Agent } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MessageId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { SubagentActivationSpec, SubagentRuntime } from '@deepseek-ai/dsh-subagent'
import { ToolContextUnavailableError, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { describe, expect, it, vi } from 'vitest'
import { createArxivDelegateTool } from '../src/delegate.ts'
import { ArxivReviewError } from '../src/error.ts'
import { ARXIV_ROLES } from '../src/presets.ts'

const parent = { session: { header: { delegationDepth: 0 } }, options: {} } as Agent
const child = { session: { header: { delegationDepth: 1 } }, options: {} } as Agent

function execWith(agent?: Agent, signal: AbortSignal = new AbortController().signal): ToolRunContext {
  return { agent, signal } as Partial<ToolRunContext> as ToolRunContext
}

function stubSubagents(result: Awaited<ReturnType<SubagentRuntime['startActivation']>>['result']) {
  const dispose = vi.fn(async () => {})
  const startActivation = vi.fn(async (spec: SubagentActivationSpec) => ({
    childId: spec.childId ?? brandString<SessionId>('child'),
    name: 'agent-1',
    messageId: brandString<MessageId>('message'),
    result,
    dispose,
  }))
  return { subagents: { startActivation }, startActivation, dispose }
}

describe('arxiv_delegate tool', () => {
  it('starts the selected role preset with its output schema and returns the structured result as JSON', async () => {
    const retriever = ARXIV_ROLES.find(role => role.name === 'retriever')!
    const result = Promise.resolve({ output: [], stopReason: 'completed' as const, structured: { papers: [] } })
    const { subagents, startActivation, dispose } = stubSubagents(result)
    const tool = createArxivDelegateTool(subagents, 'spawn')

    const controller = new AbortController()
    const value = await tool.execute(
      { role: 'retriever', task: 'Find papers about orchestration.', label: 'Retrieve papers' },
      execWith(parent, controller.signal),
    )

    expect(value).toBe('{"papers":[]}')
    expect(startActivation).toHaveBeenCalledWith({
      provider: 'spawn',
      label: 'Retrieve papers',
      parent,
      agentPreset: retriever.presetId,
      outputSchema: retriever.outputSchema,
      prompt: [{ type: 'text', text: 'Find papers about orchestration.' }],
      signal: controller.signal,
      delivery: 'caller',
    })
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('rejects a role run that ends without structured output and still disposes the activation', async () => {
    const result = Promise.resolve({ output: [], stopReason: 'error' as const, diagnostic: 'model failed' })
    const { subagents, dispose } = stubSubagents(result)
    const tool = createArxivDelegateTool(subagents, 'spawn')

    const error = await tool.execute({ role: 'reviewer', task: 'Review.' }, execWith(parent))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_ROLE_FAILED')
    expect((error as Error).message).toContain('model failed')
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('refuses a delegated role agent', async () => {
    const { subagents, startActivation } = stubSubagents(Promise.resolve({ output: [], stopReason: 'completed' as const }))
    const tool = createArxivDelegateTool(subagents, 'spawn')

    const error = await tool.execute({ role: 'analyst', task: 'Analyze.' }, execWith(child))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_INVALID_ARGUMENT')
    expect(startActivation).not.toHaveBeenCalled()
  })

  it('requires a calling agent', async () => {
    const { subagents } = stubSubagents(Promise.resolve({ output: [], stopReason: 'completed' as const }))
    const tool = createArxivDelegateTool(subagents, 'spawn')

    const error = await tool.execute({ role: 'analyst', task: 'Analyze.' }, execWith())
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ToolContextUnavailableError)
  })

  it('renders a generic delegate card', () => {
    const { subagents } = stubSubagents(Promise.resolve({ output: [], stopReason: 'completed' as const }))
    const tool = createArxivDelegateTool(subagents, 'spawn')
    const args = { role: 'analyst', task: 'Analyze.' }

    expect(tool.presentCall?.(args)).toEqual({
      card: 'generic',
      title: 'Run arXiv analyst role',
      kind: 'execute',
      rawInput: args,
    })
  })
})
