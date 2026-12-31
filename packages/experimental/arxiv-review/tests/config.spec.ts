import { Context } from '@deepseek-ai/cordis'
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
]

describe('arxiv-review configuration', () => {
  it('applies defaults and keeps them for fields the config does not set', async () => {
    expect(plugin.Config({})).toEqual({ maxPapers: 5, maxRounds: 3, timeBudgetMinutes: 30 })
    expect(plugin.Config({ maxPapers: 20 })).toEqual({ maxPapers: 20, maxRounds: 3, timeBudgetMinutes: 30 })
    expect(plugin.Config({ timeBudgetMinutes: 0.5 })).toEqual({ maxPapers: 5, maxRounds: 3, timeBudgetMinutes: 0.5 })

    const ctx = new Context()
    await expect(ctx.plugin(plugin, { maxPapers: 20 })).resolves.toBeDefined()
    await ctx.fiber.dispose()
  })

  it.each(invalidValues)('rejects %s=%s at plugin load', async (field, value) => {
    const config: Config = { [field]: value }
    expect(() => plugin.Config(config)).toThrow(field)
    const ctx = new Context()
    const error = await ctx.plugin(plugin, config).then(() => undefined, (reason: unknown) => reason)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('invalid config:')
    expect((error as Error).message).toContain(field)
    await ctx.fiber.dispose()
  })
})
