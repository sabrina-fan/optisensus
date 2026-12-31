import assert from 'node:assert/strict'
import { checkBehavior, type Sample, type Suites } from './scenarios.mts'
export type { Suites } from './scenarios.mts'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'

export const base = 'tools/migration'
export const output = '.cache/migration'
// 共享快照的脱敏范围与原包核对方法见根目录 README。
const referenceTree = '13cb4e562e47ce09a02cb095b57251642fe2fd78'

// 直接运行 node 时也使用本仓安装的 CLI，不回退到 PATH 中的同名工具。
// 仅复用 Node 编译产物。每次检查照常读取源码和执行规则。
const compileCache = process.env.NODE_COMPILE_CACHE ?? resolve('.cache/node-compile')
const localTools = new Map([
  ['tsc', 'typescript'],
  ['depcruise', 'dependency-cruiser'],
  ['playwright', '@playwright/test'],
  ['codemod', 'codemod'],
])

function localCommand(command: string, args: string[]) {
  const pkg = localTools.get(command)
  if (pkg) {
    const dir = resolve('node_modules', pkg)
    const entry = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8')).bin?.[command]
    assert(typeof entry === 'string', `缺少本地工具 ${command}，请核对 pnpm 安装结果`)
    args = [resolve(dir, entry), ...args]
    command = process.execPath
  }
  return { command, args, env: pkg ? { ...process.env, NODE_COMPILE_CACHE: compileCache } : process.env }
}
export async function runAsync(name: string, params: string[], timeout = 30000) {
  const { command, args, env } = localCommand(name, params)
  const { stdout } = await promisify(execFile)(command, args, {
    env,
    timeout,
    encoding: 'utf8',
    killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024 * 1024,
  })
  return stdout
}
export function reportCommandFailure(error: unknown) {
  if (error && typeof error === 'object' && 'stdout' in error && error.stdout) console.error(error.stdout)
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}

export function run(
  name: string,
  params: string[],
  input = '',
  timeout = 30000,
  overrides: Record<string, string | undefined> = {},
) {
  const { command, args, env } = localCommand(name, params)
  return execFileSync(command, args, {
    env: { ...env, ...overrides },
    encoding: 'utf8',
    input,
    timeout,
    killSignal: 'SIGKILL',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

export function checkCompiler() {
  return verifyCompilerVersion(run('tsc', ['--version']))
}

export function verifyCompilerVersion(stdout: string) {
  const version: string = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies.typescript
  const actual = stdout.trim()
  assert.match(version, /^7\.\d+\.\d+$/, '项目需锁定 TS 7 的具体版本')
  assert.equal(actual, `Version ${version}`, `本地 TypeScript 版本不符，期望 ${version}，实际 ${actual}`)
  return version
}

export function inventory() {
  const tree = run('git', ['rev-parse', 'HEAD:references']).trim()
  assert.equal(tree, referenceTree, '参考快照版本改变，请先核对来源和行为样例')
  const changes = run('git', ['status', '--porcelain', '-uall', '--', 'references'])
  assert.equal(changes, '', '参考快照有本地改动，保留现场并停止回放')
  const counts: Record<string, number> = {}
  for (const path of run('git', ['ls-files', '-z', 'references']).split('\0')) {
    const project = path.split('/')[1]
    if (project) counts[project] = (counts[project] ?? 0) + 1
  }
  return { tree, counts }
}

export function catalog() {
  const spec = readFileSync('docs/Optisensus.md', 'utf8')
  const todos = readFileSync('docs/to-do-list.md', 'utf8').split(/\r?\n/)
  const rows = spec.split(/\r?\n/).filter((line) => /^\| (IC|CY|JM|SH|PL|MP)-\d{3} \|/.test(line))
  const tasks = rows.map((line) => {
    const [id, name, ...details] = line
      .slice(1, -1)
      .split('|')
      .map((s) => s.trim())
    assert(id && name)
    const backend = id.startsWith('MP-')
    const pattern = backend ? `】${id} ` : `** · ${id}　`
    const index = todos.findIndex((s) => /^- \[[ xX]\] /.test(s) && s.includes(pattern))
    const todo = todos[index]
    assert(todo, `缺少待办 ${id}`)
    return {
      id,
      name: name.replace(/^【.+?】/, ''),
      backend,
      pending: details[0] === '待确认',
      details,
      acceptance: todo.split(pattern).at(-1),
      line: index + 1,
    }
  })
  assert.equal(new Set(tasks.map((t) => t.id)).size, tasks.length)
  assert.equal(tasks.length, 74)
  return tasks
}

export type Task = ReturnType<typeof catalog>[number]

const increments = new Map([
  ['IC-CLIPBOARD-CROSS', 'IC-002'],
  ['CY-HISTORY-REOPEN', 'CY-008'],
  ['CY-HISTORY-FULLTEXT', 'CY-008'],
  ['CY-CC0-CATALOG', 'CY-014'],
])

export function resolveMigrationId(requested: string | undefined, tasks: Task[], suites: Suites) {
  if (requested === undefined) return
  const id = increments.get(requested) ?? requested
  assert(
    tasks.some((task) => task.id === id),
    '无此编号 ' + requested,
  )
  if (id !== requested) {
    const current = suites[id]?.some(
      (sample) =>
        !sample.replay && sample.kind !== 'historical' && sample.behavior.startsWith(requested + ' '),
    )
    assert(current, id + ' 缺少增量样例 ' + requested)
  }
  return id
}

export const probes: Readonly<Record<string, Readonly<{ path: string; digest: string; fn: string }>>> =
  Object.freeze({
    'IC-006': {
      path: 'references/InfiniteCanvas/upstream/web/src/lib/comfy-workflow-json.ts',
      digest: 'bc610bff9d607c570549cd8b76cdf67e4fd314d1f12d2589bfedb4983ec1ecb7',
      fn: 'parseComfyWorkflowJSON',
    },
    'CY-011': {
      path: 'references/CY-Studio/app/book_browser.py',
      digest: '355c4b5d9143d5cc53615b8a98bc5943e834b336722c82fb307fef13401e0342',
      fn: 'source_for',
    },
    'JM-005': {
      path: 'references/即梦自动生成工作台/app/balanced_segments.py',
      digest: 'bf1481e5c8b54b8dabcc0257b3567f715c9287da62c080bd4a83cc1db3cb6185',
      fn: 'split_script',
    },
  })
for (const probe of Object.values(probes)) Object.freeze(probe)

function replayAuthorized(id: string) {
  return Object.hasOwn(probes, id) && process.env.OPTISENSUS_MIGRATION_REPLAY === id
}

const scopes = ['frame', 'annotation', 'revision']
function checkScope(id: string, s: Sample) {
  const valid = id === 'CY-007' ? scopes.includes(s.scope ?? '') : s.scope === undefined
  assert(valid, '无效样例 scope ' + id + ' ' + s.name)
}

export function validate(tasks: Task[], suites: Suites, targets = `${base}/targets`) {
  for (const id of Object.keys(probes)) assert(suites[id], `缺少原版样例 ${id}`)
  for (const [id, samples] of Object.entries(suites)) {
    const task = tasks.find((t) => t.id === id)
    assert(task && !task.pending, `未知或待定编号 ${id}`)
    assert(Array.isArray(samples) && samples.length, `空样例集 ${id}`)
    validateSamples(id, samples)
  }
  validateTargets(targets, suites)
}

function validateSamples(id: string, samples: Sample[]) {
  const seen = new Set<string>()
  for (const s of samples) {
    assert(typeof s.name === 'string' && s.name.trim() && !seen.has(s.name), `样例名为空或重复 ${id}`)
    checkScope(id, s)
    checkBehavior(id, s)
    assert(!s.replay || Object.hasOwn(probes, id), id + ' 无原版探针')
    seen.add(s.name)
    assert(Object.hasOwn(s, 'input') && Object.hasOwn(s, 'expected'), `样例不完整 ${id} ${s.name}`)
  }
}

function validateTargets(targets: string, suites: Suites) {
  const dir = lstatSync(targets, { throwIfNoEntry: false })
  if (!dir) return
  assert(dir.isDirectory(), `适配器目录无效 ${targets}`)
  const allowed = new Set(Object.keys(suites).map((id) => `${id}.mts`))
  for (const file of readdirSync(targets, { withFileTypes: true })) {
    if (file.name === '.DS_Store') continue
    assert(
      file.isFile() && allowed.has(file.name),
      `适配器 ${file.name} 必须对应已确认且有样例的编号，格式为 <编号>.mts`,
    )
  }
}

// Only the three reviewed pure functions run in a separate process. No snapshot
// imports in the tools or product. Feed the exact bytes checked above via stdin.
export function replay(id: string, inputs: unknown[]) {
  const probe = probes[id]
  assert(probe && replayAuthorized(id), id + ' 原版回放待授权或不在白名单')
  const bytes = readFileSync(probe.path)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), probe.digest, `原版文件变化 ${id}`)
  const source = bytes.toString('utf8')
  if (probe.path.endsWith('.ts')) {
    const script = `${source}
      const results = JSON.parse(process.argv[2]).map(input => {
        try { return {value: ${probe.fn}(input)} }
        catch (e) { return {error: e instanceof Error ? e.message : String(e)} }
      })
      console.log(JSON.stringify(results, (key, value) => {
        if ((typeof value === 'number' && !Number.isFinite(value)) ||
            ['undefined', 'function', 'symbol'].includes(typeof value)) {
          throw new TypeError('原版回放值无法无损序列化，字段 ' + key)
        }
        return value
      }))`
    return JSON.parse(
      run(
        process.execPath,
        ['--permission', '--input-type=module-typescript', '-', JSON.stringify(inputs)],
        script,
        5000,
      ),
    ) as unknown
  }
  const script = `${source}
import json, sys
results = []
for case in json.loads(sys.argv[1]):
    try:
        results.append({"value": ${probe.fn}(**case)})
    except ValueError as err:
        results.append({"error": str(err)})
print(json.dumps(results, ensure_ascii=True, allow_nan=False))`
  return JSON.parse(
    run('python3', ['-I', '-B', '-S', '-X', 'utf8', '-', JSON.stringify(inputs)], script, 5000),
  ) as unknown
}

export function compare(samples: Sample[], actual: unknown) {
  assert(Array.isArray(actual) && actual.length === samples.length, '输出必须为等长 JSON 数组')
  return samples.flatMap((s, index) =>
    isDeepStrictEqual(s.expected, actual[index])
      ? []
      : [{ name: s.name, expected: s.expected, actual: actual[index] }],
  )
}

export function targetPath(id: string) {
  return `${base}/targets/${id}.mts`
}

function checkBaseline(id: string, baseline: Sample[], gateId?: string) {
  if (!Object.hasOwn(probes, id)) {
    assert(!baseline.length, id + ' 无原版探针')
    return
  }
  assert(baseline.length, id + ' 缺少原版回放样例')
  if (gateId !== id || !replayAuthorized(id)) return
  return compare(
    baseline,
    replay(
      id,
      baseline.map((s) => s.input),
    ),
  )
}

export function checkTask(
  task: Task,
  samples: Sample[] = [],
  target = targetPath(task.id),
  apiBuild?: string,
  gateId?: string,
) {
  const { id, pending } = task

  for (const sample of samples) checkBehavior(id, sample)
  const baseline = samples.filter((sample) => sample.replay)
  const current = samples.filter((sample) => sample.kind !== 'historical')
  const source = probes[id]?.path
  const row = { ...task, count: current.length, replayPlanned: baseline.length, replayCount: 0, source }
  if (!samples.length) {
    assert(!existsSync(target), id + ' 有适配器但没有样例')
    return { ...row, state: pending ? 'pending' : 'empty' }
  }
  const differences = checkBaseline(id, baseline, gateId)
  if (differences) {
    row.replayCount = baseline.length
    if (differences.length) return { ...row, state: 'drift', differences }
  }
  if (!current.length) return { ...row, state: 'waiting' }
  return checkTarget(row, target, current, apiBuild)
}

function checkTarget(
  row: Task & { count: number; replayPlanned: number; replayCount: number; source: string | undefined },
  target: string,
  samples: Sample[],
  apiBuild: string | undefined,
) {
  const { id } = row
  if (!existsSync(target)) return { ...row, state: 'waiting' }
  const inputs = samples.map((sample) => sample.input)
  const actual: unknown = JSON.parse(
    run(process.execPath, [target], JSON.stringify(inputs), 10000, { OPTISENSUS_MIGRATION_BUILD: apiBuild }),
  )
  const differences = compare(samples, actual)
  if (differences.length) return { ...row, state: 'failed', differences }
  if (id === 'CY-007') {
    const missing = scopes.filter((scope) => !samples.some((s) => s.scope === scope))
    if (missing.length) return { ...row, state: 'partial', missing }
  }
  if (row.replayCount < row.replayPlanned) return { ...row, state: 'blocked' }
  return { ...row, state: 'matched', differences }
}

export type Row = Omit<ReturnType<typeof checkTask>, 'replayCount' | 'replayPlanned'> & {
  replayPlanned?: number
  replayCount?: number
  missing?: string[]
}
export function gate(rows: Row[], id?: string) {
  const selection = id ? rows.filter((row) => row.id === id) : rows
  assert(selection.length, `未找到编号 ${id}`)
  const blocked = selection.filter((row) => row.pending || row.count <= 0 || row.state !== 'matched')
  assert(
    !blocked.length,
    `样例对照未通过 ${blocked.length}/${selection.length}，${blocked.map((row) => row.id + (row.state === 'blocked' ? ' 原版回放待授权' : '')).join(' ')}`,
  )
}
