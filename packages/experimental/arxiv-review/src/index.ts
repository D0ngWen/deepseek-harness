/** Multi-agent arXiv literature review pipeline plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import z from '@deepseek-ai/schemastery'
import { ARXIV_ROLE_PRESETS } from './presets.ts'
import { createArxivSearchTool } from './tool.ts'

/** Cordis plugin name. */
export const name = 'arxiv-review'
/** Services this plugin requires. */
export const inject = ['tools', 'agentPresets']

/** Plugin configuration: iteration limits and the time budget, validated at load. */
export interface Config {
  /** Maximum papers analyzed in one review (integer ≥ 1, default 5). */
  maxPapers?: number
  /** Maximum rework rounds after review findings (integer ≥ 1, default 3). */
  maxRounds?: number
  /** Wall-clock budget for one review in minutes (positive finite number, default 30). */
  timeBudgetMinutes?: number
}

/** Loader schema for plugin configuration. */
export const Config: z<Config> = z.object({
  maxPapers: z.natural().min(1).default(5),
  maxRounds: z.natural().min(1).default(3),
  timeBudgetMinutes: z.transform(z.number(), (value) => {
    if (!Number.isFinite(value) || value <= 0) {
      throw new z.ValidationError('expected a positive finite number of minutes', { path: ['timeBudgetMinutes'] })
    }
    return value
  }).default(30),
})

/**
 * Mount the plugin, register the `arxiv_search` tool, and register the four role presets; the Loader validates
 * the configuration against {@link Config} first.
 * @param ctx - plugin context providing the tool registry and preset registry.
 * @param _config - validated plugin configuration.
 * @returns Async disposer that unregisters the role presets.
 */
export async function apply(ctx: Context, _config: Config): Promise<() => Promise<void>> {
  ctx.tools.register(createArxivSearchTool())
  const disposers: Array<() => Promise<void>> = []
  const disposeAll = async (): Promise<void> => {
    const results = await Promise.allSettled(disposers.reverse().map(dispose => dispose()))
    const failure = results.find(result => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
  try {
    for (const preset of ARXIV_ROLE_PRESETS) {
      disposers.push(await ctx.agentPresets.register(preset))
    }
  } catch (error) {
    await disposeAll().catch((rollbackError: unknown) => {
      ctx.logger.warn(`arxiv-review: preset rollback failed: ${String(rollbackError)}`)
    })
    throw error
  }
  return disposeAll
}
