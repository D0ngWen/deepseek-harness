/** Multi-agent arXiv literature review pipeline plugin. */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/** Cordis plugin name. */
export const name = 'arxiv-review'
/** Services this plugin requires. */
export const inject = []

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
 * Mount the plugin; the Loader validates the configuration against {@link Config} first.
 * @param _ctx - plugin context; unused.
 * @param _config - validated plugin configuration; unused.
 */
export function apply(_ctx: Context, _config: Config): void {}
