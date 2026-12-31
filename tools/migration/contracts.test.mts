import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import {
  base,
  catalog,
  checkCompiler,
  checkTask,
  compare,
  gate,
  output,
  probes,
  replay,
  resolveMigrationId,
  run,
  validate,
  type Suites,
} from './contracts.mts'
import { readSuites, scenarioSamples } from './scenarios.mts'
import { checkImports } from './inventory.mts'

import { render } from './report.mts'
import { scratch } from './scratch.mts'
const tasks = catalog()
const suites: Suites = readSuites()
const classification = { kind: 'added' as const, behavior: '合成对照', basis: '测试契约' }
const sample = { ...classification, name: 'control', input: [1, 2], expected: { value: [1, 2] } }

test('功能与后端能力单独核算，已移除的 CY 占位入口不能登记样例', () => {
  assert.equal(tasks.filter((t) => !t.backend).length, 62)
  assert.equal(tasks.filter((t) => t.backend).length, 12)
  assert.equal(tasks.filter((t) => t.pending).length, 0)
  validate(tasks, suites)
  for (const id of ['CY-017', 'CY-018', 'CY-019', 'CY-020', 'IC-999']) {
    assert(!tasks.some((task) => task.id === id))
    assert.throws(() => validate(tasks, { ...suites, [id]: [sample] }), /未知或待定/)
  }
  assert.throws(() => validate(tasks, { ...suites, 'IC-006': [] }), /空样例/)
  assert.throws(() => validate(tasks, { ...suites, 'IC-006': [sample, sample] }), /重复/)
})

test('增量工单只按本项实际样例进入所属编号的全组验收', () => {
  const resolve = (id?: string, data = suites) => resolveMigrationId(id, tasks, data)
  assert.equal(resolve(), undefined)
  assert.equal(resolve('CY-008'), 'CY-008')
  assert.throws(() => resolve('CY-HISTORY'), /无此编号/)
  for (const [ticket, id] of [
    ['IC-CLIPBOARD-CROSS', 'IC-002'],
    ['CY-HISTORY-REOPEN', 'CY-008'],
    ['CY-HISTORY-FULLTEXT', 'CY-008'],
    ['CY-CC0-CATALOG', 'CY-014'],
  ] as const) {
    const group = suites[id]!
    const others = group.filter((entry) => !entry.behavior.startsWith(ticket + ' '))
    const missing = { ...suites, [id]: others }
    assert.throws(() => resolve(ticket, missing), /缺少增量样例/)
    const replayOnly = {
      ...sample,
      behavior: ticket + ' 历史',
      kind: 'historical' as const,
      replay: true as const,
    }
    assert.throws(() => resolve(ticket, { ...suites, [id]: [replayOnly] }), /缺少增量样例/)
    assert.throws(() => resolve(ticket, { ...missing, 'PL-001': group }), /缺少增量样例/)
    assert.equal(resolve(ticket), id)
  }
})

test('丢行、多行、次序和类型差异均不能通过', () => {
  for (const actual of [null, [], [1, 2]]) assert.throws(() => compare([sample], actual))
  for (const value of [
    [2, 1],
    [1, '2'],
  ]) {
    assert.deepEqual(compare([sample], [{ value }]), [
      { name: sample.name, expected: sample.expected, actual: { value } },
    ])
  }
})

test('模拟适配器接收输入，未接入、运行异常和对照失败均阻断严格验收', (t) => {
  const path = scratch(t)
  const task = tasks.find((t) => t.id === 'PL-001')!
  const check = () => checkTask(task, [sample], path)
  assert.equal(check().state, 'waiting')
  assert.throws(() => gate([check()]), /未通过/)
  writeFileSync(path, 'process.exit(2)')
  assert.throws(check)
  writeFileSync(path, "console.log('[false]')")
  const mismatch = check()
  assert.equal(mismatch.state, 'failed')
  assert.throws(() => gate([mismatch]), /未通过/)
  writeFileSync(
    path,
    `import { readFileSync } from 'node:fs'
    const inputs = JSON.parse(readFileSync(0, 'utf8'))
    console.log(JSON.stringify(inputs.map(value => ({ value }))))`,
  )
  const ok = check()
  assert.equal(ok.state, 'matched')
  const pending = checkTask({ ...task, id: 'CY-999', pending: true }, [], join(output, 'missing'))
  gate([ok, pending], task.id)
  assert.throws(() => gate([ok, pending]), /未通过/)
  assert.throws(() => gate([ok], 'no-id'), /未找到/)
})

// 在隔离副本中只替换探针路径和摘要，真实注册表始终只读。
async function fixture(t: TestContext, id: string, code: string) {
  const module = scratch(t)
  const probe = probes[id]!
  const path = module + (probe.path.endsWith('.ts') ? '.ts' : '.py')
  writeFileSync(path, code)
  const digest = createHash('sha256').update(code).digest('hex')
  writeFileSync(
    module,
    readFileSync(base + '/contracts.mts', 'utf8')
      .replace(probe.path, path)
      .replace(probe.digest, digest),
  )
  writeFileSync(join(dirname(module), 'scenarios.mts'), readFileSync(base + '/scenarios.mts'))
  const isolated = (await import('../../' + module)) as typeof import('./contracts.mts')
  assert.equal(isolated.probes[id]?.path, path)
  const previous = process.env.OPTISENSUS_MIGRATION_REPLAY
  t.after(() => {
    if (previous === undefined) delete process.env.OPTISENSUS_MIGRATION_REPLAY
    else process.env.OPTISENSUS_MIGRATION_REPLAY = previous
  })
  process.env.OPTISENSUS_MIGRATION_REPLAY = id
  return isolated
}

test('授权仅限单个白名单编号，摘要变化即停止', async (t) => {
  const id = 'JM-005'
  const isolated = await fixture(t, id, 'def split_script(**case): return float("nan") if case else 42')
  assert.deepEqual(isolated.replay(id, [{}]), [{ value: 42 }])
  assert.throws(() => isolated.replay(id, [{ invalid: true }]), /Out of range float values/)
  process.env.OPTISENSUS_MIGRATION_REPLAY = 'IC-006'
  assert.throws(() => isolated.replay(id, []), /待授权/)
  process.env.OPTISENSUS_MIGRATION_REPLAY = id
  writeFileSync(isolated.probes[id]!.path, 'raise RuntimeError()')
  assert.throws(() => isolated.replay(id, [{}]), /原版文件变化/)
  process.env.OPTISENSUS_MIGRATION_REPLAY = 'fixture'
  assert.throws(() => isolated.replay('fixture', []), /白名单/)
  assert(Object.isFrozen(probes) && Object.isFrozen(probes[id]))
})

test('适配器必须使用准确编号，并对应已确认且有样例的任务', (t) => {
  const dir = dirname(scratch(t))
  const subset = { ...suites }
  delete subset['IC-001']
  const valid = join(dir, 'JM-005.mts')
  writeFileSync(valid, '')
  validate(tasks, subset, dir)
  for (const name of ['JM-05.mts', 'IC-999.mts', 'jm-005.mts', 'CY-017.mts', 'JM-005.ts', 'IC-001.mts']) {
    const path = join(dir, name)
    renameSync(valid, path)
    assert.throws(() => validate(tasks, subset, dir), /适配器/, name)
    renameSync(path, valid)
  }
})

test('原版回放拒绝丢失的字段和非有限值，保留字符串异常', async (t) => {
  const code = `function parseComfyWorkflowJSON(input: string) {
    if (input === 'error') throw 'invalid input'
    return {nested: [({nan: NaN, infinity: Infinity, missing: undefined})[input]]}
  }`
  const isolated = await fixture(t, 'IC-006', code)
  for (const key of ['nan', 'infinity', 'missing']) {
    assert.throws(() => isolated.replay('IC-006', [key]), /无法无损序列化/)
  }
  assert.deepEqual(isolated.replay('IC-006', ['error']), [{ error: 'invalid input' }])
})

test('Python 依赖图包含同目录相对导入和别名，不把上级同名模块算进来', (t) => {
  const dir = dirname(scratch(t))
  const paths = ['caller', 'first', 'second', 'third', 'outside'].map((name) => `${dir}/${name}.py`)
  for (const path of paths) writeFileSync(path, '')
  writeFileSync(
    paths[0]!,
    'from . import first as a, second\nfrom .third import ok\nfrom .. import outside\n',
  )
  const graph = JSON.parse(run('python3', ['-IBS', `${base}/python-imports.py`], JSON.stringify(paths)))
  assert.deepEqual(graph[paths[0]!], paths.slice(1, 4))
  writeFileSync(paths[1]!, 'invalid syntax!')
  const skipped = JSON.parse(
    run('python3', ['-IBS', `${base}/python-imports.py`, paths[1]!], JSON.stringify(paths)),
  ) as Record<string, string[]>
  assert.deepEqual(skipped[paths[0]!], paths.slice(1, 4))
  assert(!Object.hasOwn(skipped, paths[1]!))
})

test('本地编译器必须与仓库锁定的 TS 7 一致', () => {
  assert.match(checkCompiler(), /^7\./)
})

test('平台不能反向依赖业务，工作台之间禁止直接引用，且不能形成环', async (t) => {
  const dir = dirname(scratch(t))
  const report = join(dir, 'graph.json')
  const files = ['platform', 'modules/infinite-canvas', 'modules/cy-studio', 'modules/jimeng'].map(
    (folder) => {
      mkdirSync(join(dir, folder), { recursive: true })
      return `${dir}/${folder}/index.mts`
    },
  )
  writeFileSync(files[0]!, "import '../modules/jimeng/index.mts'")
  writeFileSync(files[1]!, "import '../cy-studio/index.mts'")
  writeFileSync(files[2]!, "import '../jimeng/index.mts'")
  writeFileSync(files[3]!, "import '../infinite-canvas/index.mts'")
  await assert.rejects(checkImports(files, report), /依赖边界违规/)
  const violations = JSON.parse(readFileSync(report, 'utf8')).summary.violations as {
    rule: { name: string }
  }[]
  for (const rule of [
    'no-cycles',
    'platform-independent',
    'isolate-infinite-canvas',
    'isolate-cy-studio',
    'isolate-jimeng',
  ]) {
    assert(
      violations.some((v) => v.rule.name === rule),
      rule,
    )
  }
  writeFileSync(files[0]!, "import 'node:fs'")
  for (const file of files.slice(1)) writeFileSync(file, "import '../../platform/index.mts'")
  await checkImports(files, report)
})

test('批量改写只输出差异，拒绝范围外文件', () => {
  const path = `${base}/preview.mts`
  const before = readFileSync(path)
  const args = [path, './contracts.mts', './replacement.mts']
  const diff = run(process.execPath, [...args, path, `${base}/run.mts`])
  assert.equal(diff.match(/^diff --git /gm)?.length, 2)
  assert.match(diff, /^\+import .*replacement\.mts/m)
  run('git', ['apply', '--check', '-'], diff)
  assert.deepEqual(readFileSync(path), before)
  assert.throws(() => run(process.execPath, [...args, probes['IC-006']!.path]), /自有 TS/)
  assert.throws(() => run(process.execPath, [path, args[1]!, '..\\ReferEnces\\old.ts', path]), /禁止导入/)
})

test('CY-007 取帧通过仍须独立覆盖批注与改片', (t) => {
  const path = scratch(t)
  writeFileSync(
    path,
    `import {readFileSync} from 'node:fs'
 console.log(JSON.stringify(JSON.parse(readFileSync(0,'utf8')).map(value=>({value}))))`,
  )
  const task = tasks.find((t) => t.id === 'CY-007')!
  const all = ['frame', 'annotation', 'revision'].map((scope) => ({ ...sample, name: scope, scope }))
  const part = checkTask(task, all.slice(0, 1), path)
  assert.throws(() => gate([part]), /未通过/)
  assert.doesNotThrow(() => gate([checkTask(task, all, path)]))
})

test('拒绝未标注或错误的 CY-007 子项及其他编号误用', () => {
  for (const bad of [sample, { ...sample, scope: 'frames' }])
    assert.throws(() => validate(tasks, { ...suites, 'CY-007': [bad] }), /scope/)
  assert.throws(() => validate(tasks, { ...suites, 'PL-001': [{ ...sample, scope: 'frame' }] }), /scope/)
})

test('导入迁移工具不会触发命令行或回放', () => {
  assert.equal(
    run(process.execPath, ['--input-type=module', '-e', "await import('./tools/migration/run.mts')"]),
    '',
  )
})

test('同编号只回放历史输入，独立验证新版，任一漂移均阻断', async (t) => {
  const task = tasks.find((item) => item.id === 'CY-011')!
  const isolated = await fixture(t, task.id, 'def source_for(n): return n')
  const history = suites[task.id]!.filter((entry) => entry.kind === 'historical').map((entry, n) => ({
    ...entry,
    input: { n },
    expected: { value: n },
  }))
  assert.equal(history.length, 5)
  const path = scratch(t)
  writeFileSync(
    path,
    `import { readFileSync } from 'node:fs'
    const inputs=JSON.parse(readFileSync(0,'utf8'))
    if (JSON.stringify(inputs)!=='[[1,2]]') throw new Error('收到了非新版输入')
    console.log(JSON.stringify(inputs.map(value=>({value}))))`,
  )
  const authorizedCheck = (samples: Suites[string]) =>
    isolated.checkTask(task, samples, path, undefined, task.id)
  assert.equal(isolated.checkTask(task, [...history, sample], path).state, 'blocked')
  const oldOnly = authorizedCheck(history)
  assert.equal(oldOnly.count, 0)
  assert.throws(() => gate([oldOnly]), /未通过/)
  const mixed = authorizedCheck([...history, sample])
  assert.equal(mixed.replayCount, 5)
  assert.equal(mixed.count, 1)
  gate([mixed])
  const drift = authorizedCheck([{ ...history[0]!, expected: null }, ...history.slice(1), sample])
  assert.equal(drift.state, 'drift')
  assert.throws(() => gate([drift]), /未通过/)
  const wrong = authorizedCheck([...history, { ...sample, expected: null }])
  assert.equal(wrong.state, 'failed')
  assert.throws(() => gate([wrong]), /未通过/)
  assert.throws(() => gate([{ ...mixed, count: 0 }]), /未通过/)
})

test('应验行为逐组绑定来源与分类，漏组、漏期望、未知字段和冒充回放均拒绝', () => {
  const entry = { name: '例子', input: 0, expected: false }
  const group = { ...classification, samples: [entry] }
  const parse = (data: unknown) => scenarioSamples('IC-001', data)
  assert.deepEqual(parse([group]), [{ ...classification, ...entry }])
  for (const bad of [
    null,
    [],
    [group, group],
    [{ ...group, kind: 'historical' }],
    [{ ...group, kind: undefined }],
    [{ ...group, basis: ' ' }],
    [{ ...group, behavior: '' }],
    [{ ...group, samples: [] }],
    [{ ...group, samples: [{ name: '缺少期望', input: 0 }] }],
    [{ ...group, replay: true }],
    [{ ...group, samples: [{ ...entry, replay: true }] }],
  ]) {
    assert.throws(() => parse(bad))
  }
  assert.throws(() => scenarioSamples('IC-001', [group], ['合成对照', '遗漏行为']), /遗漏行为/)
})

test('原版保留的分段同时进入两条通路，旧协议不进入新版', () => {
  assert.equal(suites['JM-005']!.filter((s) => s.kind === 'retained' && s.replay).length, 6)
  for (const id of ['IC-006', 'CY-011']) {
    const old = suites[id]!.filter((s) => s.replay)
    assert.equal(old.length, 5)
    assert(old.every((s) => s.kind === 'historical'))
  }
  assert.throws(() => validate(tasks, { ...suites, 'PL-001': [{ ...sample, behavior: ' ' }] }), /行为/)
})

test('默认不读探针，仍验证新版并明确阻断严格验收', (t) => {
  const task = tasks.find((item) => item.id === 'CY-011')!
  const history = suites[task.id]!.filter((entry) => entry.kind === 'historical')
  const previous = process.env.OPTISENSUS_MIGRATION_REPLAY
  delete process.env.OPTISENSUS_MIGRATION_REPLAY
  const cwd = process.cwd()
  const dir = dirname(scratch(t))
  process.chdir(dir)
  try {
    writeFileSync('target.mts', 'console.log(\'[{"value":[1,2]}]\')')
    const row = checkTask(task, [...history, sample], 'target.mts')
    assert.equal(row.state, 'blocked')
    assert.equal(checkTask(task, [...history, sample], 'target.mts', undefined, task.id).state, 'blocked')
    assert.equal(row.replayCount, 0)
    assert.equal(row.replayPlanned, 5)
    const html = render([row], { tree: 'fixture', counts: {} }, '', {})
    assert.match(html, /未回放，待授权/)
    assert.doesNotMatch(html, /条通过/)
    assert.throws(() => gate([row]), /CY-011.*待授权/)
    assert.throws(() => replay(task.id, []), /待授权/)
    assert.equal(checkTask(task, [...history, { ...sample, expected: null }], 'target.mts').state, 'failed')
  } finally {
    process.chdir(cwd)
    if (previous !== undefined) process.env.OPTISENSUS_MIGRATION_REPLAY = previous
  }
})
