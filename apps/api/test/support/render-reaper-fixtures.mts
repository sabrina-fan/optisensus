import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveSandboxRuntimeConfig, type SandboxRuntimeConfig } from '../../src/render/sandbox-config.ts'
import type { DockerQuietResult, DockerRunner } from '../../src/render/sandbox-reaper.ts'

export const NOW = Date.parse('2026-12-25T12:00:00.000Z')
export const GRACE = 60_000
export const SCOPE_A = 'a'.repeat(64)
export const SCOPE_B = 'b'.repeat(64)
export const SCOPE_C = 'c'.repeat(64)

export type Fixture = {
  id: string
  name: string
  status: string
  created: string
  labels: Record<string, string> | undefined
}

type FixtureInput = {
  id: string
  name: string
  status: string
  created: string
  jobId?: string
  ownerScope?: string
  sandboxLabel?: boolean
}

type ScopedFixtureInput = Omit<FixtureInput, 'created'> & { ageMs: number }

export type RunnerOptions = {
  rmFailure?: ReadonlySet<string>
  ignoreFilters?: boolean
  removeOnRm?: boolean
  duplicateOutput?: boolean
  fullInspectId?: boolean
  inspectIdOverride?: ReadonlyMap<string, string>
}

export function ago(ms: number): string {
  return new Date(NOW - ms).toISOString()
}

export function fixture(input: FixtureInput): Fixture {
  return {
    id: input.id,
    name: input.name,
    status: input.status,
    created: input.created,
    labels: {
      ...(input.sandboxLabel === false ? {} : { 'optisensus.render.sandbox': '1' }),
      ...(input.jobId === undefined ? {} : { 'optisensus.render.job': input.jobId }),
      ...(input.ownerScope === undefined ? {} : { 'optisensus.render.owner': input.ownerScope }),
    },
  }
}

export function scopedFixture(input: ScopedFixtureInput): Fixture {
  return fixture({ ...input, created: ago(input.ageMs) })
}

export function inspectJson(item: Fixture, id = item.id): string {
  return JSON.stringify([
    {
      Id: id,
      Name: `/${item.name}`,
      Created: item.created,
      State: { Status: item.status },
      Config: { Labels: item.labels ?? null },
    },
  ])
}

function labelFilters(args: readonly string[]): [string, string][] {
  const filters: [string, string][] = []
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== '--filter') continue
    const raw = args[index + 1]
    if (raw === undefined || !raw.startsWith('label=')) continue
    const label = raw.slice('label='.length)
    const separator = label.indexOf('=')
    if (separator === -1) continue
    filters.push([label.slice(0, separator), label.slice(separator + 1)])
  }
  return filters
}

function psResult(fixtures: Fixture[], options: RunnerOptions, args: readonly string[]): DockerQuietResult {
  const filters = options.ignoreFilters === true ? [] : labelFilters(args)
  const matching = fixtures.filter((item) =>
    filters.every(([key, value]) => (item.labels ?? {})[key] === value),
  )
  const ids = matching.flatMap((item) => (options.duplicateOutput === true ? [item.id, item.id] : [item.id]))
  return { code: 0, stdout: `${ids.join('\n')}${ids.length > 0 ? '\n' : ''}`, stderr: '' }
}

function inspectResult(fixtures: Fixture[], options: RunnerOptions, id: string): DockerQuietResult {
  const item = fixtures.find((candidate) => candidate.id === id)
  if (item === undefined) return { code: 1, stdout: '', stderr: 'missing' }
  const inspectId =
    options.inspectIdOverride?.get(item.id) ??
    (options.fullInspectId === true ? item.id.padEnd(64, '0') : item.id)
  return { code: 0, stdout: inspectJson(item, inspectId), stderr: '' }
}

function rmResult(fixtures: Fixture[], options: RunnerOptions, id: string): DockerQuietResult {
  if (options.rmFailure?.has(id) === true) return { code: 1, stdout: '', stderr: 'busy' }
  if (options.removeOnRm === true) {
    const index = fixtures.findIndex((item) => item.id === id)
    if (index !== -1) fixtures.splice(index, 1)
  }
  return { code: 0, stdout: id, stderr: '' }
}

export function runnerForFixtures(
  fixtures: Fixture[],
  calls: string[][],
  options: RunnerOptions = {},
): DockerRunner {
  return async (args): Promise<DockerQuietResult> => {
    calls.push([...args])
    if (args[0] === 'ps') return psResult(fixtures, options, args)
    if (args[0] === 'inspect') return inspectResult(fixtures, options, args[1] ?? '')
    if (args[0] === 'rm') return rmResult(fixtures, options, args[2] ?? '')
    return { code: 0, stdout: '', stderr: '' }
  }
}

export function configFor(script: string): SandboxRuntimeConfig {
  return resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
  })
}

export function removedIds(calls: readonly string[][]): string[] {
  return calls
    .filter((args) => args[0] === 'rm')
    .map((args) => args[2] ?? '')
    .sort((left, right) => left.localeCompare(right))
}

export function psForScope(scope: string): string[] {
  return [
    'ps',
    '-aq',
    '--filter',
    'label=optisensus.render.sandbox=1',
    '--filter',
    `label=optisensus.render.owner=${scope}`,
  ]
}

export function writeReaperDockerScript(dir: string): string {
  const script = join(dir, 'reaper-docker.sh')
  const activeFixture = scopedFixture({
    id: 'aaaaaaaaaaaa',
    name: 'optisensus-render-active-1',
    status: 'running',
    ageMs: GRACE * 2,
    jobId: 'job-active',
    ownerScope: SCOPE_A,
  })
  const orphanFixture = scopedFixture({
    id: 'bbbbbbbbbbbb',
    name: 'optisensus-render-orphan-old',
    status: 'running',
    ageMs: GRACE * 2,
    jobId: 'job-orphan-old',
    ownerScope: SCOPE_A,
  })
  writeFileSync(
    script,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$0.log"
case "$1" in
  ps) printf 'aaaaaaaaaaaa\\nbbbbbbbbbbbb\\n' ;;
  inspect)
    case "$2" in
      aaaaaaaaaaaa) printf '%s' '${inspectJson(activeFixture)}' ;;
      bbbbbbbbbbbb) printf '%s' '${inspectJson(orphanFixture)}' ;;
      *) exit 1 ;;
    esac ;;
  rm) exit 0 ;;
  *) exit 0 ;;
esac
`,
  )
  chmodSync(script, 0o755)
  return script
}
