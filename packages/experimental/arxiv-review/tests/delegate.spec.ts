import type { Agent } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MessageId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { SubagentActivationSpec, SubagentRuntime } from '@deepseek-ai/dsh-subagent'
import { ToolContextUnavailableError, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { describe, expect, it, vi } from 'vitest'
import { createArxivDelegateTool, type ArxivDelegateConfig } from '../src/delegate.ts'
import { ArxivReviewError } from '../src/error.ts'
import { ARXIV_ROLES } from '../src/presets.ts'

const parent = { session: { id: 'parent-session', header: { delegationDepth: 0 } }, options: {} } as Agent
const child = { session: { id: 'child-session', header: { delegationDepth: 1 } }, options: {} } as Agent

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

function delegateTool(
  subagents: Pick<SubagentRuntime, 'startActivation'>,
  overrides: Partial<ArxivDelegateConfig> = {},
) {
  return createArxivDelegateTool(subagents, {
    provider: 'spawn',
    maxCalls: 40,
    timeBudgetMinutes: 30,
    ...overrides,
  })
}

function validAnalystEvidence() {
  return {
    location: 'abstract:sentence 1',
    quote: 'We study multi-agent orchestration across heterogeneous tools.',
    extractionType: 'direct_quote',
    confidence: 0.9,
    source: 'abstract',
  }
}

function validAnalystCard() {
  return {
    arxivId: '2401.12345v2',
    title: 'Multi-Agent Orchestration: A Survey',
    researchQuestion: 'How do multi-agent systems coordinate heterogeneous tools?',
    method: 'We survey orchestration architectures and compare coordination protocols.',
    data: '42 papers published between 2020 and 2024.',
    results: 'Centralized schedulers dominate; decentralized protocols remain rare.',
    limitations: 'The survey covers only English-language arXiv preprints.',
    evidence: [validAnalystEvidence()],
    qualityScore: 7.5,
    researchGaps: ['Evaluate decentralized coordination under tool failures.'],
  }
}

function textOutput(value: unknown) {
  return [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }]
}

describe('arxiv_delegate tool', () => {
  it('starts the selected role preset with its JSON schema instruction and returns the validated result as JSON', async () => {
    const retriever = ARXIV_ROLES.find(role => role.name === 'retriever')!
    const result = Promise.resolve({ output: textOutput({ papers: [] }), stopReason: 'completed' as const })
    const { subagents, startActivation, dispose } = stubSubagents(result)
    const tool = delegateTool(subagents)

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
      prompt: [{ type: 'text', text: 'Find papers about orchestration.\n\nReturn only one JSON value that conforms to this JSON Schema, with no surrounding prose or code fences:\n' + JSON.stringify(retriever.outputSchema) }],
      signal: controller.signal,
      delivery: 'caller',
    })
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('rejects a role run that does not complete and still disposes the activation', async () => {
    const result = Promise.resolve({ output: [], stopReason: 'error' as const, diagnostic: 'model failed' })
    const { subagents, dispose } = stubSubagents(result)
    const tool = delegateTool(subagents)

    const error = await tool.execute({ role: 'reviewer', task: 'Review.' }, execWith(parent))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_ROLE_FAILED')
    expect((error as Error).message).toContain('model failed')
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('rejects non-JSON role output', async () => {
    const result = Promise.resolve({ output: textOutput('plain text'), stopReason: 'completed' as const })
    const { subagents, dispose } = stubSubagents(result)
    const tool = delegateTool(subagents)

    const error = await tool.execute({ role: 'reviewer', task: 'Review.' }, execWith(parent))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_ROLE_FAILED')
    expect((error as Error).message).toContain('not valid JSON')
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('rejects role JSON that violates the role output schema', async () => {
    const result = Promise.resolve({ output: textOutput({ wrong: true }), stopReason: 'completed' as const })
    const { subagents, dispose } = stubSubagents(result)
    const tool = delegateTool(subagents)

    const error = await tool.execute({ role: 'reviewer', task: 'Review.' }, execWith(parent))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_ROLE_FAILED')
    expect((error as Error).message).toContain('does not match its output schema')
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('refuses a delegated role agent without spending budget', async () => {
    const { subagents, startActivation } = stubSubagents(Promise.resolve({ output: [], stopReason: 'completed' as const }))
    const tool = delegateTool(subagents, { maxCalls: 1 })

    const error = await tool.execute({ role: 'analyst', task: 'Analyze.' }, execWith(child))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_ROLE_FAILED')
    expect(startActivation).not.toHaveBeenCalled()
  })

  it('requires a calling agent', async () => {
    const { subagents } = stubSubagents(Promise.resolve({ output: [], stopReason: 'completed' as const }))
    const tool = delegateTool(subagents)

    const error = await tool.execute({ role: 'analyst', task: 'Analyze.' }, execWith())
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ToolContextUnavailableError)
  })

  it('renders a generic delegate card', () => {
    const { subagents } = stubSubagents(Promise.resolve({ output: [], stopReason: 'completed' as const }))
    const tool = delegateTool(subagents)
    const args = { role: 'analyst', task: 'Analyze.' }

    expect(tool.presentCall?.(args)).toEqual({
      card: 'generic',
      title: 'Run arXiv analyst role',
      kind: 'execute',
      rawInput: args,
    })
  })

  it('rejects calls once the per-session call budget is spent', async () => {
    const result = Promise.resolve({ output: textOutput({ papers: [] }), stopReason: 'completed' as const })
    const { subagents, startActivation } = stubSubagents(result)
    const tool = delegateTool(subagents, { maxCalls: 2 })

    await expect(tool.execute({ role: 'retriever', task: 'One.' }, execWith(parent))).resolves.toBe('{"papers":[]}')
    await expect(tool.execute({ role: 'retriever', task: 'Two.' }, execWith(parent))).resolves.toBe('{"papers":[]}')

    const error = await tool.execute({ role: 'retriever', task: 'Three.' }, execWith(parent))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_BUDGET_EXHAUSTED')
    expect((error as Error).message).toContain('2-call budget is exhausted')
    expect((error as Error).message).toContain('report any remaining unresolved issues truthfully')
    expect((error as Error).message).toContain('never report the review as passing')
    expect(startActivation).toHaveBeenCalledTimes(2)
  })

  it('rejects calls once the wall-clock budget measured from the first call is exceeded', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
      const result = Promise.resolve({ output: textOutput({ papers: [] }), stopReason: 'completed' as const })
      const { subagents, startActivation } = stubSubagents(result)
      const tool = delegateTool(subagents, { maxCalls: 10, timeBudgetMinutes: 30 })

      await expect(tool.execute({ role: 'retriever', task: 'One.' }, execWith(parent))).resolves.toBe('{"papers":[]}')
      vi.setSystemTime(new Date('2026-01-01T00:30:00Z'))

      const error = await tool.execute({ role: 'retriever', task: 'Two.' }, execWith(parent))
        .then(() => undefined, (reason: unknown) => reason)

      expect(error).toBeInstanceOf(ArxivReviewError)
      expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_BUDGET_EXHAUSTED')
      expect((error as Error).message).toContain('30-minute wall-clock budget is exhausted')
      expect(startActivation).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['empty evidence', { ...validAnalystCard(), evidence: [] }, /evidence must be a non-empty array/],
    [
      'fulltext evidence source',
      { ...validAnalystCard(), evidence: [{ ...validAnalystEvidence(), source: 'fulltext' }] },
      /evidence\[0\]\.source must be "abstract"/,
    ],
    [
      'confidence above 1',
      { ...validAnalystCard(), evidence: [{ ...validAnalystEvidence(), confidence: 1.5 }] },
      /confidence must be a number from 0 to 1/,
    ],
    [
      'negative confidence',
      { ...validAnalystCard(), evidence: [{ ...validAnalystEvidence(), confidence: -0.1 }] },
      /confidence must be a number from 0 to 1/,
    ],
    ['qualityScore above 10', { ...validAnalystCard(), qualityScore: 11 }, /qualityScore must be a number from 0 to 10/],
    ['negative qualityScore', { ...validAnalystCard(), qualityScore: -1 }, /qualityScore must be a number from 0 to 10/],
    ['non-object result', '"paper card text"', /result is not a JSON object/],
  ])('rejects an analyst card with %s', async (_label, structured, pattern) => {
    const result = Promise.resolve({ output: textOutput(structured), stopReason: 'completed' as const })
    const { subagents, dispose } = stubSubagents(result)
    const tool = delegateTool(subagents)

    const error = await tool.execute({ role: 'analyst', task: 'Analyze.' }, execWith(parent))
      .then(() => undefined, (reason: unknown) => reason)

    expect(error).toBeInstanceOf(ArxivReviewError)
    expect((error as ArxivReviewError).code).toBe('ARXIV_REVIEW_ROLE_FAILED')
    expect((error as Error).message).toMatch(pattern)
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('accepts a valid analyst card at the inclusive score and confidence bounds', async () => {
    const card = {
      ...validAnalystCard(),
      evidence: [{ ...validAnalystEvidence(), confidence: 1 }],
      qualityScore: 10,
    }
    const result = Promise.resolve({ output: textOutput(card), stopReason: 'completed' as const })
    const { subagents } = stubSubagents(result)
    const tool = delegateTool(subagents)

    await expect(tool.execute({ role: 'analyst', task: 'Analyze.' }, execWith(parent))).resolves.toBe(JSON.stringify(card))
  })
})
