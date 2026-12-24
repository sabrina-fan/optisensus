import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanitizedEnv } from './env.mts'

const execFileAsync = promisify(execFile)
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export type StartOutput = {
  status: string
  service: string
  roles: Record<string, string>
  counts: Record<string, number>
}

export async function runStartScript(extraEnv: Record<string, string>): Promise<StartOutput> {
  const { stdout } = await execFileAsync(process.execPath, ['scripts/start.mts'], {
    cwd: packageRoot,
    env: sanitizedEnv(extraEnv),
    timeout: 30000,
    maxBuffer: 1024 * 1024,
  })
  return JSON.parse(stdout.trim()) as StartOutput
}

export function packageDirectory(): string {
  return packageRoot
}
