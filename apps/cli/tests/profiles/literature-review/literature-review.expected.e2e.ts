/**
 * The shipped literature-review profile: installing the arXiv review bundle adds a
 * profile layer, and the installed profile runs the four recorded role presets.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { materializeProfilePatch } from '@deepseek-ai/dsh-session-snapshot'
import { execa } from 'execa'
import { describe, expect, it, onTestFinished } from 'vitest'

const root = fileURLToPath(new URL('../../../../../', import.meta.url))
const bin = join(root, 'apps/cli/lib/bin.js')
const bundle = join(root, 'packages/experimental/arxiv-review')
const presets = join(root, 'snapshots/session/arxiv-review-presets')
const replayPatch = fileURLToPath(new URL('./replay.patch.yml', import.meta.url))
const SPAWN_TIMEOUT_MS = 120_000

function taskFromFixture(path: string): string {
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.trim() === '') continue
    const record = JSON.parse(line) as {
      type?: string
      data?: { inserted?: Array<{ content?: Array<{ type?: string; text?: string }> }> }
    }
    if (record.type !== 'agent/inbox/spliced') continue
    for (const message of record.data?.inserted ?? []) {
      const text = message.content?.find(block => block.type === 'text')?.text
      if (text !== undefined) return text
    }
  }
  throw new Error('presets fixture has no user task')
}

describe.skipIf(!existsSync(bin))('literature-review profile', { retry: 0 }, () => {
  it('installs the arXiv review bundle as a profile layer and runs its recorded role presets', async () => {
    const temporary = mkdtempSync(join(tmpdir(), 'dsh-literature-review-profile-'))
    onTestFinished(() => { rmSync(temporary, { recursive: true, force: true }) })
    const home = join(temporary, '.dsh')
    const env = { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' }
    const run = async (args: readonly string[], extra: Record<string, string> = {}) => {
      const result = await execa(process.execPath, [bin, ...args], {
        cwd: temporary, env: { ...env, ...extra }, extendEnv: false, reject: false, timeout: SPAWN_TIMEOUT_MS,
      })
      expect(result.timedOut).toBe(false)
      expect(result.signal).toBeUndefined()
      return result
    }

    const added = await run(['plugin', '--profile', 'literature-review', 'add', bundle, '--offline', '--ignore-scripts'])
    expect(added.exitCode, added.stderr).toBe(0)
    expect(added.stderr).not.toContain('declares no dsh.bundle')
    const manifest = JSON.parse(readFileSync(join(home, 'profiles/literature-review/package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: string[] } }
    }
    expect(manifest.dsh.profile.bundles).toEqual([
      '@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless', '@deepseek-ai/dsh-arxiv-review',
    ])
    expect(manifest.dependencies['@deepseek-ai/dsh-arxiv-review']).toMatch(/^link:/)

    const dumped = await run(['--profile', 'literature-review', '--dump-default-config'])
    expect(dumped.exitCode, dumped.stderr).toBe(0)
    expect(dumped.stdout).toContain('id: arxiv-review')
    expect(dumped.stdout).toContain('@deepseek-ai/dsh-arxiv-review')
    expect(dumped.stdout).toContain('id: agent-preset-registry')
    expect(dumped.stdout).toContain('id: headless-runner')

    const task = taskFromFixture(join(presets, 'session.v4.jsonl'))
    const patchDir = join(temporary, 'patches')
    mkdirSync(patchDir, { recursive: true })
    const materializedPatch = materializeProfilePatch(replayPatch, temporary, 'literature-review', patchDir, 0)
    const replayed = await run(['--profile', 'literature-review', '--patch', materializedPatch, task], {
      DEEPSEEK_API_KEY: 'snapshot-replay-key',
      DSH_SNAPSHOT: 'replay',
      DSH_SNAPSHOT_FILE: join(presets, 'session.v4.jsonl'),
      DSH_SNAPSHOT_CHILD_FILES: [1, 2, 3, 4].map(index => join(presets, `session.${index}.v4.jsonl`)).join(delimiter),
      DSH_SNAPSHOT_PROVIDER: 'deepseek-official',
      DSH_SNAPSHOT_MODEL: 'deepseek-v4-flash',
    })
    expect(replayed.exitCode, replayed.stderr).toBe(0)
    expect(replayed.stdout.trim().endsWith('ALL_ROLES_DONE')).toBe(true)
  }, SPAWN_TIMEOUT_MS * 2)
})
