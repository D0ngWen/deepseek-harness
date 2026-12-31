/**
 * REAL-composition proof: the plugin registers its four role presets through the
 * Loader-composed preset registry, and each preset composes its role prompt and
 * shared tools for a bound Agent. Only the module loader boundary is stubbed.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader, { type ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import AgentRegistry, { assembleContextFor } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import { brandString } from '@deepseek-ai/dsh-brand'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as Persona from '@deepseek-ai/dsh-persona'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import * as ArxivReview from '../src/index.ts'
import {
  ARXIV_ANALYST_PROMPT,
  ARXIV_RETRIEVER_PROMPT,
  ARXIV_REVIEWER_PROMPT,
  ARXIV_ROLE_PRESET_IDS,
  ARXIV_ROLE_PRESETS,
  ARXIV_SYNTHESIZER_PROMPT,
} from '../src/presets.ts'

const ROLE_PROMPTS: Readonly<Record<string, string>> = {
  'arxiv-retriever': ARXIV_RETRIEVER_PROMPT,
  'arxiv-analyst': ARXIV_ANALYST_PROMPT,
  'arxiv-synthesizer': ARXIV_SYNTHESIZER_PROMPT,
  'arxiv-reviewer': ARXIV_REVIEWER_PROMPT,
}

const IMPLEMENTATION_WORDS = /\b(?:cordis|plugin|preset|subagent|profile|session|schema|json|http|api|xml|widget|render|ui)\b/i

let ctx: Context | undefined
let root: string | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function bootComposition(): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-arxiv-review-presets-'))
  const configPath = join(root, 'cordis.yml')
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-llm', LlmRuntime],
    ['@deepseek-ai/dsh-session-store', SessionStore],
    ['@deepseek-ai/dsh-session-data-persisted', PersistedSessionDataService],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-tool-registry-native', NativeToolRegistry],
    ['@deepseek-ai/dsh-agent', AgentRegistry],
    ['@deepseek-ai/dsh-agent-preset-registry', AgentPresets],
    ['@deepseek-ai/dsh-agent-loop', AgentLoop],
    ['@deepseek-ai/dsh-persona', Persona],
    ['@deepseek-ai/dsh-arxiv-review', ArxivReview],
  ])
  await writeFile(configPath, [...modules.keys()].filter(name => name !== '@deepseek-ai/dsh-persona').map(name => `- name: '${name}'`).join('\n') + '\n')

  const context = ctx = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const internal: ModuleLoaderV2 = {
    version: 'v2',
    loadCache: new Map(),
    async import(specifier) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
    register(): never { throw new Error('unexpected module hook registration') },
    getOrCreateModuleJob(): never { throw new Error('unexpected module job creation') },
    resolveSync(): never { throw new Error('unexpected synchronous module resolution') },
    load(): never { throw new Error('unexpected module load') },
  }
  context.loader.internal = internal
  await context.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await context.loader.await()
  for (const entry of context.loader.entries()) await entry.fiber?.await()
  return context
}

async function boundAgent(context: Context, presetId: string) {
  const handle = await context.agents.create({
    sessionId: brandString<SessionId>(`preset-${presetId}`),
    setup: async (agentCtx) => { await context.agentPresets.mount(agentCtx, presetId) },
  })
  return handle.agent
}

describe('arxiv-review role presets', () => {
  it('registers the four role presets in pipeline order and composes each role prompt', async () => {
    const loaded = await bootComposition()
    const roster = await loaded.agentPresets.list()
    expect(roster.map(row => row.id)).toEqual([...ARXIV_ROLE_PRESET_IDS])
    expect(roster.map(row => row.broken)).toEqual([undefined, undefined, undefined, undefined])

    for (const presetId of ARXIV_ROLE_PRESET_IDS) {
      const agent = await boundAgent(loaded, presetId)
      const assembly = await loaded.systemPrompt.assemble(assembleContextFor(agent))
      const persona = assembly.sections.find(section => section.name === Persona.PERSONA_PREFIX_SECTION)
      expect(persona?.text).toBe(ROLE_PROMPTS[presetId])
      expect(assembly.tools.map(tool => tool.name)).toContain('arxiv_search')
    }
  })

  it('keeps every role prompt in role-task vocabulary', () => {
    expect(ARXIV_ROLE_PRESETS.map(preset => preset.id)).toEqual([...ARXIV_ROLE_PRESET_IDS])
    for (const prompt of Object.values(ROLE_PROMPTS)) {
      expect(prompt.trim().length).toBeGreaterThan(0)
      expect(prompt).not.toMatch(IMPLEMENTATION_WORDS)
    }
    expect(new Set(Object.values(ROLE_PROMPTS)).size).toBe(4)
  })

  it('unregisters the presets and tool when the plugin fiber is disposed', async () => {
    const loaded = await bootComposition()
    expect((await loaded.agentPresets.list()).map(row => row.id)).toEqual([...ARXIV_ROLE_PRESET_IDS])
    const entry = [...loaded.loader.entries()].find(row => row.options.name === '@deepseek-ai/dsh-arxiv-review')
    await entry?.fiber?.dispose()
    expect(await loaded.agentPresets.list()).toEqual([])
    expect(loaded.tools.get('arxiv_search')).toBeUndefined()
  })
})
