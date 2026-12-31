import { candidates, reviewGraph } from './review.mts'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { getJscpdReport } from 'jscpd'
import { run } from '../migration/contracts.mts'
import { checkOwnership } from './ownership.mts'
import { checkedImports as checkImports, verified } from '../migration/validated.mts'
import { cohesion, newDebt, recordTrend } from './health.mts'
import { compareBaseline } from './baseline.mts'
import { coupling, duplication, history, diffLines } from './metrics.mts'

const out = '.cache/architecture'
mkdirSync(out, { recursive: true })
for (const file of ['index.html', 'report.json', 'view.json']) rmSync(out + '/' + file, { force: true })
const list = (...args: string[]) =>
  run('git', ['ls-files', '-z', '--exclude=/references/', ...args, '--', '.', ':!references'])
    .split('\0')
    .filter(Boolean)
const tracked = list('--cached', '--others', '--exclude-standard').filter(
  (f) => /\.(?:[mc]?[jt]sx?|pyi?|sql|prisma)$/.test(f) && existsSync(f),
)
checkOwnership(tracked)
const files = tracked.filter(
  (f) =>
    /\.(?:[mc]?[jt]sx?|pyi?)$/.test(f) &&
    !/(^|\/)(references|node_modules|dist|build|\.cache|\.env[^/]*)(\/|$)/i.test(f) &&
    existsSync(f),
)
for (const file of files) assert.equal(realpathSync(file), resolve(file))
const ts = files.filter((f) => !f.match(/\.pyi?$/))
const py = files.filter((f) => !ts.includes(f))
const bin = (name: string) =>
  resolve('.venv', process.platform === 'win32' ? 'Scripts/' + name + '.exe' : 'bin/' + name)

function comparisonBase() {
  const ref =
    process.env.ARCH_BASE ||
    process.env.CI_MERGE_REQUEST_DIFF_BASE_SHA ||
    process.env.CI_COMMIT_BEFORE_SHA ||
    (process.env.CI ? '' : 'HEAD')
  let base = ''
  if (ref === 'HEAD' || /^[a-f0-9]{7,64}$/i.test(ref)) {
    try {
      base = run('git', ['rev-parse', '--verify', ref + '^{commit}']).trim()
    } catch {
      /* 浅克隆没有基准提交 */
    }
  }
  return base
}

function changes() {
  const base = comparisonBase()
  if (!base) return { base, lines: new Map<string, Set<number>>() }
  const lines = diffLines(
    run('git', [
      'diff',
      '--raw',
      '-z',
      '--patch',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '-U0',
      base,
      '--',
      ...files,
    ]),
  )
  const untracked = new Set(list('--others', '--exclude-standard'))
  for (const file of files) {
    if (!untracked.has(file)) continue
    const count = readFileSync(file, 'utf8').match(/[^\n]*\n|[^\n]+$/g)?.length ?? 0
    const added = new Set<number>()
    for (let i = 1; i <= count; i++) added.add(i)
    lines.set(file, added)
  }
  return { base, lines }
}

const execute = promisify(execFile)
async function readDiagnostics(command: string, args: string[]) {
  const { stdout } = await execute(command, args, { timeout: 30000, maxBuffer: 16 * 1024 * 1024 })
  return JSON.parse(stdout) as unknown
}

async function diagnostics() {
  type Issue = { filename: string; code: string; message: string }
  const [ox, ruff, python] = await Promise.all([
    readDiagnostics(process.execPath, [
      'node_modules/oxlint/bin/oxlint',
      '-c',
      'tools/dev/maintainability.json',
      '--format',
      'json',
      ...ts,
    ]) as Promise<{ diagnostics: (Issue & { labels: { span: { line: number } }[] })[] }>,
    readDiagnostics(bin('ruff'), [
      'check',
      '--no-fix',
      '--exit-zero',
      '--output-format',
      'json',
      '--select',
      'C901,PLR0912,PLR0913,PLR0915',
      ...py,
    ]) as Promise<(Issue & { location: { row: number } })[]>,
    readDiagnostics(bin('python'), ['-I', 'tools/dev/python_quality.py', ...py]) as Promise<
      (Issue & { line: number })[]
    >,
  ])
  return [
    ...python,
    ...ox.diagnostics.map((d) => ({ ...d, line: d.labels[0]?.span.line ?? 1 })),
    ...ruff.map((d) => ({ ...d, line: d.location.row })),
  ].map(({ filename, line, code, message }) => ({
    file: relative('.', filename).replaceAll('\\', '/'),
    line,
    code,
    message,
  }))
}

const mode = import.meta.main ? (process.argv[2] ?? '') : ''
const deep = mode === '--deep'
const fitness = deep || mode === '--fitness'
const suites = ['architecture', 'cycles', 'governance', 'ownership', 'patterns', 'review'].map(
  (name) => 'tools/dev/' + name + '.test.mts',
)
function commandOutput(error: unknown): string {
  if (!error || typeof error !== 'object') return ''
  const output = error as Record<string, unknown>
  return ['stdout', 'stderr']
    .map((key) => output[key])
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trimEnd())
    .filter(Boolean)
    .join('\n')
}
async function testRules() {
  try {
    const result = await execute(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...suites], {
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
    })
    if (process.env.ARCH_VERBOSE === '1' || process.stdout.isTTY) {
      console.log(result.stdout.trimEnd())
    } else {
      const passed = result.stdout.match(/\bTests\s+(\d+)\s+passed\s+\(\d+\)/u)?.[1]
      console.log(passed ? `架构测试 ${passed} 项通过` : `架构测试 ${suites.length} 个套件通过`)
    }
  } catch (error) {
    const output = commandOutput(error)
    if (output) console.error(output)
    throw error
  }
}
// 同步重复扫描可能阻塞事件循环至子进程超时，先完整读取诊断输出。
const [issues, , graph] = await Promise.all([
  diagnostics(),
  verified() ? undefined : execute(bin('lint-imports'), ['--no-cache'], { timeout: 30000 }),
  checkImports(ts, out + '/dependencies.json'),
  fitness ? testRules() : undefined,
])
const { base, lines } = changes()
const scan = getJscpdReport(['--min-lines', '5', '--min-tokens', '50', ...files], { timeout: 30000 })
assert(scan.statistics.total.sources > 0, '重复扫描未覆盖任何文件')
function location({ name, start, end }: { name: string; start: number; end: number }) {
  const path = relative('.', name).replaceAll('\\', '/')
  assert(files.includes(path), '重复扫描的路径超出范围')
  return { name: path, start, end }
}
const clones = scan.duplicates.map((d) => [location(d.firstFile), location(d.secondFile)])
const delta = duplication(lines, clones.flat())
const log = run('git', [
  '-c',
  'core.quotePath=false',
  'log',
  '-100',
  '--no-merges',
  '--format=%x1e',
  '--name-only',
  '--',
  ...files,
])
const groups = coupling(ts, graph)
const changeset = base ? compareBaseline(base, ts, graph) : null
for (const g of changeset?.directories?.growth ?? [])
  console.warn('出向依赖增长', g.name, g.before, '→', g.after)
const debt = newDebt(issues, JSON.parse(readFileSync('tools/dev/debt.json', 'utf8')))
const modules = cohesion(ts, graph)
const trend = recordTrend(out + '/trend.json', {
  at: new Date().toISOString(),
  commit: base,
  issues: issues.length,
  edges: groups.reduce((n, g) => n + g.outgoing.length, 0),
  percent: scan.statistics.total.percentage,
})
const review = reviewGraph(ts, graph, base, deep)
const recent = history(log, files)
const data = {
  candidates: deep ? candidates(ts, graph, recent.hotspots) : [],
  ...review,
  fitness: {
    suites: fitness ? suites : [],
    staticChecks: ['JS/TS 导入边界', 'Python 分层', '表访问归属', '可维护性基线'],
  },

  performance: existsSync(out + '/performance.json')
    ? JSON.parse(readFileSync(out + '/performance.json', 'utf8'))
    : {},
  debt,
  modules,
  trend,
  files: files.length,
  eligible: scan.statistics.total.sources,
  base,
  delta,
  threshold: 3,
  clones,
  percent: scan.statistics.total.percentage,
  issues: issues.map((d) => ({ ...d, changed: lines.has(d.file) })),
  graph: groups,
  changeset,
  ...recent,
}
const views: Record<string, unknown> = {
  '--matrix': { directories: groups.map((g) => g.name), cells: review.matrix },
  '--diff': { base, changeset },
  '--hotspots': { commits: data.commits, hotspots: data.hotspots, pairs: data.pairs },
  '--fitness': { ...data.fitness, newDebt: debt.length },
  '--erosion': {
    base,
    exceptions: review.exceptions,
    growth: changeset?.directories?.growth ?? null,
    shared: modules.filter((m) => m.warning),
    debt,
  },
  '--deep': {
    candidates: data.candidates,
    matrix: data.matrix,
    changeset,
    base,
    removal: review.removal,
    exceptions: review.exceptions,
    hotspots: data.hotspots,
    pairs: data.pairs,
    fitness: data.fitness,
  },
}
if (mode) {
  assert(Object.hasOwn(views, mode), '未知架构选项')
  const view = views[mode]
  writeFileSync(out + '/view.json', JSON.stringify(view, null, 2))
  console.log(JSON.stringify(view, null, 2))
}
const json = JSON.stringify(data, null, 2)
const html = readFileSync('tools/dev/architecture.html', 'utf8').replace('/*REPORT*/', () =>
  json.replaceAll('<', '\\u003c'),
)
writeFileSync(out + '/report.json', json)
writeFileSync(out + '/index.html', html)
console.log(
  '架构边界通过 · 重复片段对',
  clones.length,
  '· 可维护性提醒',
  data.issues.length,
  '· 新增重复率',
  delta.percent === null ? '不可比' : delta.percent.toFixed(2) + '%',
  (delta.percent ?? 0) > data.threshold ? '超过建议值' : '',
  out + '/index.html',
)

for (const m of modules) if (m.warning) console.warn('公共目录膨胀', m.name)
if (debt.length) {
  console.error('新增可维护性问题', debt)
  process.exitCode = 1
}
