/** Multi-agent arXiv literature review pipeline plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-subagent'
import z from '@deepseek-ai/schemastery'
import { createArxivDelegateTool } from './delegate.ts'
import { ARXIV_ORCHESTRATION_SECTION, buildOrchestrationPrompt } from './orchestration.ts'
import { ARXIV_ROLE_PRESETS } from './presets.ts'
import { createArxivSearchTool } from './tool.ts'

/** Cordis plugin name. */
export const name = 'arxiv-review'
/** Services this plugin requires. */
export const inject = ['tools', 'agentPresets']

const DEFAULT_MAX_PAPERS = 5
const DEFAULT_MAX_ROUNDS = 3
const DEFAULT_TIME_BUDGET_MINUTES = 30
const DEFAULT_SUBAGENT_PROVIDER = 'spawn'

/** Plugin configuration: iteration limits, time budget, and role provider, validated at load. */
export interface Config {
  /** Maximum papers analyzed in one review (integer ≥ 1, default 5). */
  maxPapers?: number
  /** Maximum rework rounds after review findings (integer ≥ 1, default 3). */
  maxRounds?: number
  /** Wall-clock budget for one review in minutes (positive finite number, default 30). */
  timeBudgetMinutes?: number
  /** Registered subagent provider used for role agents (default `spawn`). */
  subagentProvider?: string
}

/** Loader schema for plugin configuration. */
export const Config: z<Config> = z.object({
  maxPapers: z.natural().min(1).default(DEFAULT_MAX_PAPERS),
  maxRounds: z.natural().min(1).default(DEFAULT_MAX_ROUNDS),
  timeBudgetMinutes: z.transform(z.number(), (value) => {
    if (!Number.isFinite(value) || value <= 0) {
      throw new z.ValidationError('expected a positive finite number of minutes', { path: ['timeBudgetMinutes'] })
    }
    return value
  }).default(DEFAULT_TIME_BUDGET_MINUTES),
  subagentProvider: z.string().min(1).default(DEFAULT_SUBAGENT_PROVIDER),
})

interface ResolvedConfig {
  readonly maxPapers: number
  readonly maxRounds: number
  readonly timeBudgetMinutes: number
  readonly subagentProvider: string
}

/** Resolve validated configuration to required values with schema defaults applied. */
function resolveConfig(config: Config): ResolvedConfig {
  const parsed = Config(config)
  return {
    maxPapers: parsed.maxPapers ?? DEFAULT_MAX_PAPERS,
    maxRounds: parsed.maxRounds ?? DEFAULT_MAX_ROUNDS,
    timeBudgetMinutes: parsed.timeBudgetMinutes ?? DEFAULT_TIME_BUDGET_MINUTES,
    subagentProvider: parsed.subagentProvider ?? DEFAULT_SUBAGENT_PROVIDER,
  }
}

/**
 * Mount the plugin, register the `arxiv_search` tool and four role presets, and add the lead orchestration prompt
 * and `arxiv_delegate` tool when the subagent and system-prompt services are available. The Loader validates the
 * configuration against {@link Config} first.
 * @param ctx - plugin context providing the tool registry and preset registry.
 * @param config - validated plugin configuration.
 * @returns Async disposer that unregisters the role presets.
 */
export async function apply(ctx: Context, config: Config): Promise<() => Promise<void>> {
  const resolved = resolveConfig(config)
  ctx.tools.register(createArxivSearchTool())
  ctx.inject(['tools', 'subagents', 'systemPrompt'], (scoped) => {
    scoped.tools.register(createArxivDelegateTool(scoped.subagents, resolved.subagentProvider))
    scoped.systemPrompt.section({
      name: ARXIV_ORCHESTRATION_SECTION,
      order: scoped.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1,
      text: context => context.session?.header.origin === 'subagent'
        ? ''
        : buildOrchestrationPrompt(resolved),
    })
  })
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
