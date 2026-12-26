import { createHash } from 'node:crypto'
import { existsSync, readFileSync, lstatSync } from 'node:fs'
import { readSuites, type Sample } from '../migration/scenarios.mts'
import { catalog, probes, targetPath, run, type Row } from '../migration/contracts.mts'

export const root = '.cache/verify'
export const jsonFile = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))
export const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')
export function inputs() {
  const files = run('git', [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    '.',
    ':!references',
  ]).split('\0')
  const watched = files.filter((f) =>
    /\.(?:[mc]?[jt]sx?|pyi?|json|ya?ml|toml|lock|sql|prisma|md|tla|lean|cfg|smt2|html|css|csv|cjs)$/.test(f),
  )
  const records: Record<string, string> = {}
  for (const f of new Set(watched)) {
    if (lstatSync(f, { throwIfNoEntry: false })?.isFile()) records[f] = digest(f)
  }
  records['references/'] = run('git', ['rev-parse', 'HEAD:references']).trim()
  return records
}
type Inputs = ReturnType<typeof inputs>
export function changes(old: Inputs, current: Inputs) {
  return [...new Set([...Object.keys(old), ...Object.keys(current)])].filter((k) => old[k] !== current[k])
}
export type Baseline = { id: string; inputs: Inputs; hash: string }
function resultRows(id: string) {
  const data = jsonFile(root + '/' + id + '/migration/results.json') as { rows: Row[] }
  return data.rows
}
function last(id: string) {
  const file = id ? root + '/' + id + '/inputs.json' : root + '/latest.json'
  if (!existsSync(file)) return
  const saved = jsonFile(file) as Baseline
  if (id && saved.id !== id) throw Error('证据批次不一致')
  if (!/^[a-f0-9]{32}$/.test(saved.id)) throw Error('无效的存档编号')
  const diff = changes(saved.inputs, inputs())
  const path = root + '/' + saved.id + '/migration/results.json'
  if (!existsSync(path) || digest(path) !== saved.hash) diff.push(path)
  if (run('git', ['status', '--porcelain', '-uall', '--', 'references'])) diff.push('references/')
  return { id: saved.id, diff, rows: diff.length ? [] : resultRows(saved.id) }
}
function caseSummary(items: Sample[], id: string) {
  const cases = 'tools/migration/cases.json'
  return {
    samples: items.filter((s) => s.kind !== 'historical').length,
    replays: items.filter((s) => s.replay).length,
    tests: existsSync('tools/migration/scenarios/' + id + '.json')
      ? 'tools/migration/scenarios/' + id + '.json'
      : items.length
        ? cases + '#' + id
        : null,
  }
}
function mapFeatures(rows: Row[]) {
  const suites = readSuites()
  const spec = readFileSync('docs/Optisensus.md', 'utf8').split(/\r?\n/)
  return catalog().map(({ id, name, line, pending }) => ({
    id,
    name,
    pending,
    spec: 'docs/Optisensus.md:' + (spec.findIndex((s) => s.startsWith('| ' + id + ' |')) + 1),
    todo: 'docs/to-do-list.md:' + line,
    source: probes[id]?.path ?? null,
    ...caseSummary(suites[id] ?? [], id),
    target: existsSync(targetPath(id)),
    adapter: targetPath(id),
    state: rows.find((row) => row.id === id)?.state ?? 'unknown',
    check: 'pnpm verify feature ' + id,
  }))
}
function review(diff: string[]) {
  const code = diff.filter((f) => /\.(?:[cm]?[jt]sx?|py|html|sql)$/.test(f) && !/(?:test|spec)\./.test(f))
  if (!code.length) return []
  const checks = [
    [/test[._]|\.spec\.|cases\.json|migration\/scenarios\/[^/]+\.json/, '行为测试与样例'],
    [/\/SKILL\.md$/, '项目验收技能'],
    [/\/features\/|regression\.json/, '用户入口与回归映射'],
  ] as const
  return checks.filter(([pattern]) => !diff.some((f) => pattern.test(f))).map(([, note]) => note)
}
export function coverage(id = '') {
  const previous = last(id)
  const changed = previous?.diff ?? []
  const features = mapFeatures(previous?.rows ?? [])
  return {
    baseline: previous?.id ?? null,
    review: review(changed),
    changed,
    fresh: previous?.diff.length === 0,
    matched: features.filter((f) => f.state === 'matched').length,
    total: features.length,
    features,
  }
}
