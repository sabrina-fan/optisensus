import { spawnSync } from 'node:child_process'

// --force、范围选择等显式参数交给 Stryker，避免被 Turbo 误作缓存选项。
const args = process.argv.slice(2)
const command = args.length
  ? ['node_modules/@stryker-mutator/core/bin/stryker.js', 'run', 'stryker.config.json', ...args]
  : ['node_modules/turbo/bin/turbo', 'run', 'mutation:run', '--cache=local:rw']
const result = spawnSync(process.execPath, command, { stdio: 'inherit', timeout: 120000 })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
