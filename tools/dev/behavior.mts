import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { finished } from 'node:stream/promises'
import { run } from 'node:test'
import { catalog } from '../migration/contracts.mts'
import { behaviorSuites } from './behavior-suites.mts'

export function selectBehavior(filter = '') {
  const tasks = catalog().filter((task) => !task.pending)
  assert.deepEqual(
    Object.keys(behaviorSuites).sort(),
    tasks.map((t) => t.id).sort(),
    '新版行为清单与交付范围不一致',
  )
  const selected = tasks.filter((t) => !filter || t.id === filter || t.id.split('-')[0] === filter)
  assert(selected.length, '编号不存在或仍待定')
  const owners = new Map<string, string>()
  for (const { id } of selected) {
    const suites = behaviorSuites[id]
    assert(suites?.length, id + ' 无行为测试')
    for (const suite of suites) {
      const [app, name] = suite.split('/')
      const file = 'apps/' + app + '/test/' + name + '.test.mts'
      assert(/^(api|web)\/[a-z0-9-]+$/.test(suite) && existsSync(file), id + ' 缺少 ' + file)
      assert(!owners.has(file), file + ' 重复归属')
      owners.set(file, id)
    }
  }
  return owners
}

type Counts = {
  tests: number
  passed: number
  skipped: number
  todo: number
  cancelled: number
  failed: number
}
export function complete(counts: Counts) {
  return (
    counts.passed > 0 &&
    counts.tests === counts.passed &&
    counts.skipped === 0 &&
    counts.todo === 0 &&
    counts.cancelled === 0 &&
    counts.failed === 0
  )
}

async function main() {
  const args = process.argv.slice(2)
  assert(args.length <= 1, '只接受一个工作台或编号')
  const owners = selectBehavior(args[0])
  const results = new Map<string, Counts>()
  const errors: string[] = []
  const stream = run({ files: [...owners.keys()], concurrency: 2, timeout: 180000 })
  let success = false
  stream.on('test:summary', ({ file, counts, success: ok }) => {
    if (!file) success = ok
    else if (ok && complete(counts)) results.set(relative(process.cwd(), file), counts)
  })
  stream.on('test:fail', ({ file, line, name }) => {
    const path = file ? relative(process.cwd(), file) : ''
    errors.push([owners.get(path), path + ':' + line, name].join(' '))
  })
  await finished(stream.resume())
  const rows = Array.from(owners, ([file, id]) => ({ id, file, counts: results.get(file) ?? null }))
  const missing = rows.filter((row) => !row.counts)
  const path = '.cache/behavior/' + (args[0] || 'all') + '.json'
  mkdirSync('.cache/behavior', { recursive: true })
  for (const row of missing) errors.push(row.id + ' ' + row.file + ' 失败、跳过或缺少完整测试结果')
  writeFileSync(path, JSON.stringify({ time: new Date().toISOString(), rows, errors }, null, 2))
  if (!success || errors.length) {
    console.error([...errors.slice(0, 6), '详情 ' + path].join('\n'))
    process.exitCode = 1
    return
  }
  const passed = rows.reduce((sum, r) => sum + (r.counts?.passed ?? 0), 0)
  console.log(
    '新版行为通过 ' +
      new Set(owners.values()).size +
      ' 项，' +
      passed +
      ' 条测试。原版对照仅在取得单项授权后另跑 pnpm migration:gate。' +
      path,
  )
}
if (import.meta.main) await main()
