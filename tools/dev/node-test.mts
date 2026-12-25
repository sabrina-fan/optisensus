import { spawnSync } from 'node:child_process'
import { testReporter } from './test-reporter.mts'

const result = spawnSync(
  process.execPath,
  ['--test', `--test-reporter=${testReporter()}`, ...process.argv.slice(2)],
  { stdio: 'inherit' },
)
if (result.error) throw result.error
process.exitCode = result.status ?? 1
