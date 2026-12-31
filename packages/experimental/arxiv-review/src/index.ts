/** Multi-agent arXiv literature review pipeline plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-subagent'
import z from '@deepseek-ai/schemastery'
import { createArxivDelegateTool } from './delegate.ts'
import { ARXIV_ORCHESTRATION_SECTION, buildOrchestrationPrompt } from './orchestration.ts'
import { ARXIV_ROLE_PRESETS, ARXIV_ROLE_PRESET_IDS, ARXIV_ROLE_RESTRICTED_TOOLS } from './presets.ts'
import { createArxivSearchTool } from './tool.ts'

/** Cordis plugin name. */
export const name = 'arxiv-review'
/** Services this plugin requires. */
export const inject = ['tools', 'agentPresets']

const DEFAULT_MAX_PAPERS = 5
const DEFAULT_MAX_ROUNDS = 3
const DEFAULT_MAX_CALLS = 40
const DEFAULT_TIME_BUDGET_MINUTES = 30
const DEFAULT_REQUEST_TIMEOUT_SECONDS = 30
const DEFAULT_MAX_SEARCH_LIMIT = 50
const DEFAULT_SUBAGENT_PROVIDER = 'spawn'

/** Plugin configuration: iteration limits, budgets, retrieval limits, and role provider, validated at load. */
export interface Config {
  /** Maximum papers analyzed in one review (integer ≥ 1, default 5). */
  maxPapers?: number
  /** Maximum rework rounds after review findings (integer ≥ 1, default 3). */
  maxRounds?: number
  /** Maximum `arxiv_delegate` activations per parent review session (integer ≥ 1, default 40). */
  maxCalls?: number
  /** Wall-clock budget for one review in minutes, measured from the first delegation (positive finite number, default 30). */
  timeBudgetMinutes?: number
  /** Timeout for one arXiv API request in seconds (positive finite number, default 30). */
  requestTimeoutSeconds?: number
  /** Largest accepted `arxiv_search` limit (integer ≥ 1, default 50). */
  maxSearchLimit?: number
  /** Registered subagent provider used for role agents (default `spawn`). */
  subagentProvider?: string
}

/** Loader schema for plugin configuration. */
export const Config: z<Config> = z.object({
  maxPapers: z.natural().min(1).default(DEFAULT_MAX_PAPERS),
  maxRounds: z.natural().min(1).default(DEFAULT_MAX_ROUNDS),
  maxCalls: z.natural().min(1).default(DEFAULT_MAX_CALLS),
  timeBudgetMinutes: z.transform(z.number(), (value) => {
    if (!Number.isFinite(value) || value <= 0) {
      throw new z.ValidationError('expected a positive finite number of minutes', { path: ['timeBudgetMinutes'] })
    }
    return value
  }).default(DEFAULT_TIME_BUDGET_MINUTES),
  requestTimeoutSeconds: z.transform(z.number(), (value) => {
    if (!Number.isFinite(value) || value <= 0) {
      throw new z.ValidationError('expected a positive finite number of seconds', { path: ['requestTimeoutSeconds'] })
    }
    return value
  }).default(DEFAULT_REQUEST_TIMEOUT_SECONDS),
  maxSearchLimit: z.natural().min(1).default(DEFAULT_MAX_SEARCH_LIMIT),
  subagentProvider: z.string().min(1).default(DEFAULT_SUBAGENT_PROVIDER),
})

type ResolvedConfig = Required<Config>

/** Resolve validated configuration to required values with schema defaults applied. */
function resolveConfig(config: Config): ResolvedConfig {
  return Config(config) as Required<Config>
}

const ROLE_PRESET_IDS = new Set<string>(ARXIV_ROLE_PRESET_IDS)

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
  ctx.tools.register(createArxivSearchTool({
    maxSearchLimit: resolved.maxSearchLimit,
    requestTimeoutSeconds: resolved.requestTimeoutSeconds,
  }))

  const roleRestrictions = new Map<Agent, () => void>()
  const restrictRoleAgent = (agent: Agent): void => {
    const preset = agent.session.header.agentPreset
    if (preset === undefined || !ROLE_PRESET_IDS.has(preset) || roleRestrictions.has(agent)) return
    roleRestrictions.set(agent, agent.ctx.tools.restrict({ deny: [...ARXIV_ROLE_RESTRICTED_TOOLS] }))
  }
  ctx.on('agent/created', ({ agent }) => {
    restrictRoleAgent(agent)
    return undefined
  }, { global: true })
  ctx.on('agent/disposed', ({ agent }) => {
    const dispose = roleRestrictions.get(agent)
    roleRestrictions.delete(agent)
    dispose?.()
  }, { global: true })
  ctx.effect(() => () => {
    for (const dispose of roleRestrictions.values()) dispose()
    roleRestrictions.clear()
  }, 'arxiv-review: role tool restrictions')
  const agents = ctx.get('agents')
  if (agents !== undefined) {
    for (const agent of agents.list()) restrictRoleAgent(agent)
  }

  ctx.inject(['tools', 'subagents', 'systemPrompt'], (scoped) => {
    scoped.tools.register(createArxivDelegateTool(scoped.subagents, {
      provider: resolved.subagentProvider,
      maxCalls: resolved.maxCalls,
      timeBudgetMinutes: resolved.timeBudgetMinutes,
    }))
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
    let firstFailure: unknown
    let hasFailure = false
    for (const dispose of [...disposers].reverse()) {
      try {
        await dispose()
      } catch (error: unknown) {
        if (!hasFailure) {
          hasFailure = true
          firstFailure = error
        }
      }
    }
    if (hasFailure) throw firstFailure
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
