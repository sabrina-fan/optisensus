import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { run } from '../migration/contracts.mts'
import { checkImports } from '../migration/inventory.mts'
import { affected } from './impact.mts'

const plan = process.argv.includes('--plan')
async function selection() {
  const git = (...args: string[]) =>
    run('git', [...args, '-z', '--', '.', ':!references'])
      .split('\0')
      .filter(Boolean)
  const base = process.env.ARCH_BASE || 'HEAD'
  if (!/^(HEAD|[a-f0-9]{7,64})$/.test(base)) return null
  let changed: string[]
  try {
    changed = [
      ...git('diff', '--no-renames', '--name-only', '--cached', base),
      ...git('diff', '--no-renames', '--name-only'),
      ...git('ls-files', '--others', '--exclude-standard', '--exclude=/references/'),
    ]
    if (run('git', ['status', '--porcelain', '-uall', '--', 'references'])) return null
  } catch {
    return null
  }
  if (
    !changed.length ||
    changed.some(
      (f) =>
        !existsSync(f) ||
        !/^((modules|packages|platform|apps|devices)\/.*\.[cm]?[jt]sx?|devices\/media\/player\.html)$/.test(
          f,
        ),
    )
  )
    return null
  mkdirSync('.cache', { recursive: true })
  async function planGraph() {
    const paths = git('ls-files', '--cached', '--others', '--exclude-standard', '--exclude=/references/')
    const files = paths.filter((p) => /\.[cm]?[jt]sx?$/.test(p) && existsSync(p))
    return checkImports(files, '.cache/affected.json')
  }
  const graph = plan ? await planGraph() : await (await import('./quality.mts')).workspace()
  const registry: Record<string, string[]> = JSON.parse(readFileSync('tools/dev/regression.json', 'utf8'))
  return affected(changed, graph, registry)
}
function execute(...args: string[]) {
  const result = spawnSync(process.execPath, args, {
    stdio: 'inherit',
    timeout: args[1] === 'verify' ? 330000 : 150000,
  })
  assert.equal(result.status, 0, result.error?.message ?? args.join(' '))
}
const tasks = await selection()
console.log('回归范围', tasks ?? '全量验证')
if (!plan) {
  if (!tasks?.length) execute('--run', 'verify')
  else {
    execute('--run', 'public:check')
    for (const task of tasks) {
      if (task === 'media') execute('--run', 'test:media')
      else if (task.startsWith('unit:')) execute('node_modules/vitest/vitest.mjs', 'run', task.slice(5))
      else {
        assert.match(task, /^[a-zA-Z0-9-]+$/)
        execute(
          'node_modules/@playwright/test/cli.js',
          'test',
          '-c',
          'tools/migration/playwright.config.mts',
          '--grep',
          '@' + task + '\\b',
        )
      }
    }
  }
}
