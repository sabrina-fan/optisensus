import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, readdirSync } from 'node:fs'
import { run } from '../migration/contracts.mts'

const current = spawnSync('git', ['config', '--get', 'core.hooksPath'], { encoding: 'utf8', timeout: 5000 })
assert(current.status === 0 || current.status === 1, '读取 Git 钩子配置失败')
const path = current.stdout.trim()
assert(!path || path === '.githooks', `已有钩子路径 ${path}，未覆盖`)
if (!path) {
  const dir = run('git', ['rev-parse', '--git-path', 'hooks']).trim()
  if (existsSync(dir)) {
    const other = readdirSync(dir).filter((name) => !name.endsWith('.sample'))
    assert(!other.length, `保留已有钩子 ${other.join(' ')}，请先合并`)
  }
}
accessSync('.githooks/pre-commit', constants.X_OK)
run('git', ['config', '--local', 'core.hooksPath', '.githooks'])
console.log('已启用本仓 .githooks/pre-commit')
