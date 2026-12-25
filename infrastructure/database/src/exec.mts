import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { sanitizedEnv } from './env.mts'

const execFileAsync = promisify(execFile)
const moduleDirectory = dirname(fileURLToPath(import.meta.url))
const built = basename(dirname(moduleDirectory)) === 'dist'
const packageRoot = built ? resolve(moduleDirectory, '../..') : resolve(moduleDirectory, '..')
const require = createRequire(import.meta.url)

export function packageRootDirectory(): string {
  return packageRoot
}

export function prismaCliPath(): string {
  const manifest = require.resolve('prisma/package.json')
  return resolve(dirname(manifest), 'build/index.js')
}

export async function runPrisma(
  args: readonly string[],
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<string> {
  try {
    const result = await execFileAsync(process.execPath, [prismaCliPath(), ...args], {
      cwd: packageRoot,
      env: sanitizedEnv(extraEnv),
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 4 * 1024 * 1024,
    })
    return [result.stdout, result.stderr]
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .join('\n')
  } catch (error) {
    const detail = error as { stdout?: string; stderr?: string; message?: string }
    const output = [detail.stderr, detail.stdout, detail.message]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .join('\n')
    throw new Error(`Prisma 命令失败: prisma ${args.join(' ')}\n${output}`)
  }
}
