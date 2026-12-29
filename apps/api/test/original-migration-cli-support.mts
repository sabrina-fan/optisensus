import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const cliPath = join(root, 'tools/original-data-migration/cli.mts')

export function cleanEnv(overrides: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('OPTISENSUS_'))),
    NODE_ENV: process.env.NODE_ENV ?? 'test',
    ...overrides,
  }
}

export function runCli(args: readonly string[], env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
    env,
    timeout: 90_000,
  })
}

export function cliArgs(
  command: string,
  source: string,
  cache: string,
  scope: { workspaceId: string; ownerNamespace: string; userId: string },
  extra: readonly string[] = [],
): string[] {
  return [
    command,
    '--source',
    source,
    '--workspace-id',
    scope.workspaceId,
    '--owner-namespace',
    scope.ownerNamespace,
    '--user-id',
    scope.userId,
    '--cache-dir',
    cache,
    ...extra,
  ]
}
