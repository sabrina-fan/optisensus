import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { IntegrationError } from '../integration/safety.mts'
import { validateRunId } from '../integration/safety.mts'
import type { DrillOptions } from './state.mts'

function parseOptions(argv: readonly string[]): Record<string, string> {
  const options: Record<string, string> = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? ''
    if (arg === '--keep-workdir') {
      options.keepWorkdir = '1'
      continue
    }
    if (!arg.startsWith('--')) continue
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) {
      throw new IntegrationError('ARGS_INVALID', `参数 ${arg} 缺少值`)
    }
    options[arg.slice(2)] = value
    index += 1
  }
  return options
}

export function parseArgs(argv: readonly string[], repoRoot: string): DrillOptions {
  const options = parseOptions(argv)
  const runId = validateRunId(options['run-id'] ?? `qa-rec-${randomBytes(3).toString('hex')}`)
  return {
    runId,
    runtimeRoot: resolve(options['runtime-root'] ?? '/Users/tongchong/Desktop/tc-agent-runtime'),
    evidenceDir: resolve(options['evidence-dir'] ?? resolve(repoRoot, '.cache/recovery-evidence')),
    stage: options.stage === 'core' ? 'core' : 'full',
    keepWorkdir: options.keepWorkdir === '1',
  }
}
