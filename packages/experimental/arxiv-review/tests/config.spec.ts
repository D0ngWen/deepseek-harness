import { Context, Service } from '@deepseek-ai/cordis'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { describe, expect, it } from 'vitest'
import * as plugin from '../src/index.ts'
import type { Config } from '../src/index.ts'

const invalidValues: [keyof Config, number][] = [
  ['maxRounds', -1],
  ['maxRounds', 0],
  ['maxRounds', 1.5],
  ['maxRounds', Number.NaN],
  ['maxPapers', 0],
  ['maxPapers', 2.5],
  ['maxPapers', Number.POSITIVE_INFINITY],
  ['timeBudgetMinutes', 0],
  ['timeBudgetMinutes', -1],
  ['timeBudgetMinutes', Number.NaN],
  ['timeBudgetMinutes', Number.POSITIVE_INFINITY],
  ['maxCalls', -1],
  ['maxCalls', 0],
  ['maxCalls', 1.5],
  ['maxCalls', Number.NaN],
  ['maxCalls', Number.POSITIVE_INFINITY],
  ['requestTimeoutSeconds', 0],
  ['requestTimeoutSeconds', -1],
  ['requestTimeoutSeconds', Number.NaN],
  ['requestTimeoutSeconds', Number.POSITIVE_INFINITY],
  ['maxSearchLimit', -1],
  ['maxSearchLimit', 0],
  ['maxSearchLimit', 1.5],
  ['maxSearchLimit', Number.NaN],
  ['maxSearchLimit', Number.POSITIVE_INFINITY],
]

class StubAgentPresets extends Service {
  constructor(ctx: Context) { super(ctx, 'agentPresets') }

  async register(): Promise<() => Promise<void>> {
    return async () => {}
  }
}

async function contextWithTools(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(StubAgentPresets)
  return ctx
}

describe('arxiv-review configuration', () => {
  it('applies defaults and keeps them for fields the config does not set', async () => {
    const defaults = {
      maxPapers: 5,
      maxRounds: 3,
      maxCalls: 40,
      timeBudgetMinutes: 30,
      requestTimeoutSeconds: 30,
      maxSearchLimit: 50,
      subagentProvider: 'spawn',
    }
    expect(plugin.Config({})).toEqual(defaults)
    expect(plugin.Config({ maxPapers: 20 })).toEqual({ ...defaults, maxPapers: 20 })
    expect(plugin.Config({ maxCalls: 12, maxSearchLimit: 20, requestTimeoutSeconds: 5 })).toEqual({
      ...defaults,
      maxCalls: 12,
      maxSearchLimit: 20,
      requestTimeoutSeconds: 5,
    })
    expect(plugin.Config({ timeBudgetMinutes: 0.5 })).toEqual({ ...defaults, timeBudgetMinutes: 0.5 })
    expect(plugin.Config({ subagentProvider: 'custom' })).toEqual({ ...defaults, subagentProvider: 'custom' })

    const ctx = await contextWithTools()
    await expect(ctx.plugin(plugin, { maxPapers: 20 })).resolves.toBeDefined()
    await ctx.fiber.dispose()
  })

  it('rejects an empty subagentProvider at plugin load', async () => {
    expect(() => plugin.Config({ subagentProvider: '' })).toThrow('subagentProvider')
    const ctx = await contextWithTools()
    const error = await ctx.plugin(plugin, { subagentProvider: '' }).then(() => undefined, (reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('subagentProvider')
    await ctx.fiber.dispose()
  })

  it.each(invalidValues)('rejects %s=%s at plugin load', async (field, value) => {
    const config: Config = { [field]: value }
    expect(() => plugin.Config(config)).toThrow(field)
    const ctx = await contextWithTools()
    const error = await ctx.plugin(plugin, config).then(() => undefined, (reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('invalid config:')
    expect((error as Error).message).toContain(field)
    await ctx.fiber.dispose()
  })
})
