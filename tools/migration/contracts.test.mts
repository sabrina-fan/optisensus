import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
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
  run,
  validate,
  type Suites,
} from './contracts.mts'
import { checkImports } from './inventory.mts'

function scratch(t: TestContext) {
  mkdirSync(output, { recursive: true })
  const dir = mkdtempSync(join(output, 'test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'example.mts')
}

const tasks = catalog()
const suites: Suites = JSON.parse(readFileSync(`${base}/cases.json`, 'utf8'))
const sample = { name: 'control', input: [1, 2], expected: { value: [1, 2] } }

test('功能、后端能力和待定范围单独核算', () => {
  assert.equal(tasks.filter((t) => !t.backend).length, 66)
  assert.equal(tasks.filter((t) => t.backend).length, 12)
  assert.deepEqual(
    tasks.filter((t) => t.pending).map((t) => t.id),
    ['CY-017', 'CY-018', 'CY-019', 'CY-020'],
  )
  validate(tasks, suites)
  for (const id of ['CY-017', 'IC-999']) {
    assert.throws(() => validate(tasks, { ...suites, [id]: [sample] }), /未知或待定/)
  }
  assert.throws(() => validate(tasks, { ...suites, 'IC-006': [] }), /空样例/)
  assert.throws(() => validate(tasks, { ...suites, 'IC-006': [sample, sample] }), /重复/)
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
  const pending = checkTask(
    tasks.find((t) => t.pending)!,
    [],
    join(output, 'missing'),
  )
  gate([ok, pending], task.id)
  assert.throws(() => gate([ok, pending]), /未通过/)
  assert.throws(() => gate([ok], 'no-id'), /未找到/)
})

test('改变期望会触发原版漂移，不能用新版结果覆盖', (t) => {
  const task = tasks.find((t) => t.id === 'CY-011')!
  const result = checkTask(task, [{ ...sample, input: { book: {} } }], scratch(t))
  assert.equal(result.state, 'drift')
  assert.throws(() => gate([result]), /未通过/)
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

test('原版回放拒绝丢失的字段和非有限值，保留字符串异常', (t) => {
  const path = scratch(t) + '.ts'
  const code = `function example(input: string) {
    if (input === 'error') throw 'invalid input'
    return {nested: [({nan: NaN, infinity: Infinity, missing: undefined})[input]]}
  }`
  writeFileSync(path, code)
  probes.fixture = { path, digest: createHash('sha256').update(code).digest('hex'), fn: 'example' }
  t.after(() => {
    delete probes.fixture
  })
  for (const key of ['nan', 'infinity', 'missing']) {
    assert.throws(() => replay('fixture', [key]), /无法无损序列化/)
  }
  assert.deepEqual(replay('fixture', ['error']), [{ error: 'invalid input' }])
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
})

test('本地编译器必须与仓库锁定的 TS 7 一致', () => {
  assert.match(checkCompiler(), /^7\./)
})

// 每条语句使用独立入口，一次扫描后逐文件核对，防止某条违规掩盖漏检。
function assertBlocked(dir: string, statements: string[], rule: string, error: RegExp) {
  const paths = statements.map((statement, index) => {
    const path = join(dir, `case-${index}.mts`)
    writeFileSync(path, statement)
    return path
  })
  const report = join(dir, 'blocked.json')
  assert.throws(() => checkImports(paths, report), error)
  const { summary } = JSON.parse(readFileSync(report, 'utf8')) as {
    summary: { violations: { from: string; rule: { name: string } }[] }
  }
  assert.equal(summary.violations.length, paths.length)
  for (const path of paths) {
    assert.equal(summary.violations.find((v) => v.from === path)?.rule.name, rule, path)
  }
}

test('阻断大小写变体、静态导入、类型导入、再导出和动态字面量导入旧源码并保留报告', (t) => {
  const path = scratch(t)
  const report = join(dirname(path), 'dependencies.json')
  const source = `../../../${probes['IC-006']!.path}`
  assertBlocked(
    dirname(path),
    [
      `import '${source}'`,
      `import type { X } from '${source}'`,
      `await import('${source}')`,
      `export * from '${source.replace('references', 'References')}'`,
      `require('${source.replace('references', 'REFERENCES')}')`,
    ],
    'no-snapshot-import',
    /参考源码导入/,
  )
  writeFileSync(path, "import 'node:fs'")
  checkImports([path], report)
  assert.deepEqual(JSON.parse(readFileSync(report, 'utf8')).summary.violations, [])
})

test('中台源码路径即使无法解析也必须拦截，允许近似名称', (t) => {
  const path = scratch(t)
  const report = join(dirname(path), 'dependencies.json')
  const missing = resolve(dirname(path), 'tc-agent-runtime/platform/missing.ts')
  const targets = [
    '../../../../tc-agent-runtime/platform/missing.ts',
    '../../../../TC-Agent-Runtime',
    String.raw`..\..\tc-agent-runtime\platform\missing.ts`,
    missing,
    pathToFileURL(missing).href,
  ]
  assertBlocked(
    dirname(path),
    targets.map((target) => `import ${JSON.stringify(target)}`),
    'no-runtime-source',
    /no-runtime-source/,
  )
  writeFileSync(path, "import './tc-agent-runtime-sdk/index.ts'")
  checkImports([path], report)
})

test('平台不能反向依赖业务，工作台之间禁止直接引用，且不能形成环', (t) => {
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
  assert.throws(() => checkImports(files, report), /依赖边界违规/)
  const data = readFileSync(report, 'utf8')
  for (const rule of [
    'no-cycles',
    'platform-independent',
    'isolate-infinite-canvas',
    'isolate-cy-studio',
    'isolate-jimeng',
  ]) {
    assert(data.includes(rule), rule)
  }
  writeFileSync(files[0]!, "import 'node:fs'")
  for (const file of files.slice(1)) writeFileSync(file, "import '../../platform/index.mts'")
  checkImports(files, report)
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
