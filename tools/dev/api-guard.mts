import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Operation } from './business-api-coverage.mts'
import { inspectSource, type Binding } from './api-guard-source.mts'

type Evidence = Binding & {
  features: string[]
  operation: string
  entry: string
  test: string
  verification: string
  testLink: string
}
type Row = Evidence & { kind: string }
type Report = { rows: Row[]; errors: string[]; review: string[]; staticOnly: string[]; remaining: string[] }
const pending = (row: Row) => row.kind === 'gap' || row.kind === 'pending'
const gap = (row: Row) => pending(row) || !row.entry || !row.test
const rank = ['unverified', 'client-call-static', 'client-result-static']

function sameEndpoint(old: Row, row: Row) {
  return (
    old.kind === row.kind && old.client === row.client && old.method === row.method && old.path === row.path
  )
}

function preservesEvidence(old: Row, row: Row) {
  return (
    (old.verification === 'static' || row.verification === old.verification) &&
    rank.indexOf(row.testLink) >= rank.indexOf(old.testLink)
  )
}

function preserves(old: Row, row: Row) {
  if (old.operation !== row.operation || (old.entry && old.entry !== row.entry) || (old.test && !row.test))
    return false
  if (pending(old) && !pending(row)) return !gap(row)
  return sameEndpoint(old, row) && preservesEvidence(old, row)
}

function expand(rows: Row[]) {
  return rows.flatMap((row) => row.features.map((id) => ({ id, row })))
}

function describe(id: string, row: Row) {
  return [
    id,
    row.operation,
    row.entry,
    row.client,
    row.method,
    row.path,
    row.verification,
    row.testLink,
  ].join(' ')
}

export function regressions(before: Report, after: Report) {
  const errors = [...after.errors]
  for (const name of ['remaining', 'staticOnly', 'review'] as const) {
    const previous = new Set(before[name])
    for (const item of after[name]) if (!previous.has(item)) errors.push(name + ' 新增 ' + item)
  }
  const current = expand(after.rows)
  // 先匹配已有实证，最后处理待补项。每项只能消费一次。
  const old = expand(before.rows).sort((a, b) => Number(gap(a.row)) - Number(gap(b.row)))
  for (const { id, row } of old) {
    const index = current.findIndex((item) => item.id === id && preserves(row, item.row))
    if (index < 0) errors.push('覆盖倒退 ' + describe(id, row))
    else current.splice(index, 1)
  }
  for (const { id, row } of current) if (gap(row)) errors.push('新增缺口 ' + describe(id, row))
  return errors
}

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024 })
const read = (file: string) => readFileSync(file, 'utf8')

function manifests(base?: string) {
  return ['ic', 'cy', 'jm', 'shared'].flatMap((domain) => {
    const file = 'apps/web/lib/business-api/coverage/' + domain + '.json'
    return JSON.parse(base ? git('show', base + ':' + file) : read(file)) as Operation[]
  })
}

function report(dir: string, base?: string) {
  const coverage = JSON.parse(read(join(dir, 'coverage.json'))) as {
    operations: Operation[]
    gaps: Operation[]
    remaining: string[]
  }
  const evidence = JSON.parse(read(join(dir, 'evidence.json'))) as Omit<Report, 'rows' | 'remaining'> & {
    evidence: Evidence[]
  }
  assert.deepEqual(coverage.operations, manifests(base), dir + ' 与版本登记不一致')
  assert.deepEqual(evidence.errors, [], dir + ' 双向核查失败')
  assert.equal(evidence.evidence.length, coverage.operations.length)
  const rows = coverage.operations.map((operation, index) => {
    const item = evidence.evidence[index]!
    for (const field of ['features', 'operation', 'entry', 'client', 'method', 'path', 'test'] as const)
      assert.deepEqual(item[field], operation[field], dir + ' 证据不一致 ' + operation.operation)
    assert(rank.includes(item.testLink) && item.verification && Array.isArray(item.locations))
    return { ...item, kind: operation.kind }
  })
  assert.deepEqual(
    coverage.gaps,
    coverage.operations.filter((_, i) => gap(rows[i]!)),
  )
  const { review, staticOnly, errors } = evidence
  return { rows, review, staticOnly, errors, remaining: coverage.remaining }
}

function scan(base: string, rows: Row[]) {
  const known = new Set(git('ls-tree', '-r', '--name-only', '-z', base, '--', 'apps/web').split('\0'))
  const changed = new Set(
    git('diff', '--no-renames', '--name-only', '-z', base, '--', 'apps/web').split('\0'),
  )
  const files = globSync('apps/web/{app,public,lib}/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html,htm}')
  const issues: string[] = []
  const legacy: string[] = []
  for (const path of files.sort()) {
    if (!statSync(path).isFile()) continue
    const source = read(path)
    const before = !known.has(path) ? '' : changed.has(path) ? git('show', base + ':' + path) : source
    issues.push(...inspectSource(path, source, rows, before, legacy))
  }
  return { issues, legacy }
}

if (import.meta.main) {
  const [base, dir] = process.argv.slice(2)
  assert(
    base && /^[a-f0-9]{7,40}$/iu.test(base) && dir,
    '用法 node tools/dev/api-guard.mts <对照提交 SHA> <该提交的双向报告目录>',
  )
  const output = '.cache/business-api'
  if (existsSync(output)) assert.notEqual(realpathSync(dir), realpathSync(output), '对照报告应单独存放')
  const before = report(dir, base)
  execFileSync(process.execPath, ['tools/dev/business-api.mts'], { timeout: 240000, stdio: 'inherit' })
  const after = report(output)
  const { issues, legacy } = scan(base, after.rows)
  const errors = [...regressions(before, after), ...issues]
  const { remaining, review, staticOnly } = after
  const gaps = after.rows.filter(gap)
  writeFileSync(
    '.cache/api-guard.json',
    JSON.stringify({ base, errors, gaps, remaining, staticOnly, review, legacy }, null, 2) + '\n',
  )
  console.log({
    errors: errors.length,
    gaps: gaps.length,
    remaining: remaining.length,
    staticOnly: staticOnly.length,
    review: review.length,
    legacy,
  })
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
}
