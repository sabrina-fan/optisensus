import assert from 'node:assert/strict'
import { baseline, freshReport, withOriginal } from './api-guard-baseline.mts'
import { checkInterfaces, readRoutes } from './api-guard-routes.mts'
import { existsSync, globSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { matches } from './business-api-probes.mts'
import type { RequestEvidence } from './business-api-probe-runtime.mts'
import type { Operation } from './business-api-coverage.mts'
import { inspectSource, type Binding } from './api-guard-source.mts'

type Evidence = Binding & {
  features: string[]
  operation: string
  entry: string
  test: string
  verification: string
  clientAssertionLines?: number[]
  observations?: { index: number; via: string }[]
  testLink: string
}
type Row = Evidence & { kind: string }
type Report = {
  trace?: RequestEvidence[]
  rows: Row[]
  errors: string[]
  review: string[]
  staticOnly: string[]
  remaining: string[]
}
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

const stopClient = 'cy.bookBatch.stopStudioCreationRun'
const stopPath =
  '/api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/runs/{runId}/stop'
const stopReview = stopClient + ' 路径由调用方提供 api,workbench,workspaces,workbenches,books'

function observedFetch(row: Row, trace: RequestEvidence[]) {
  return row.observations?.some(({ via, index }) => {
    const request = trace[index]
    return via === 'fetch' && request && !request.via && matches(row, request)
  })
}

function testedExport(row: Row, trace: RequestEvidence[] = []) {
  return (
    row.test.startsWith('apps/web/test/') &&
    row.testLink === 'client-result-static' &&
    row.clientAssertionLines?.some((line) => line > 0) &&
    row.verification === 'synthetic-fetch' &&
    observedFetch(row, trace)
  )
}

// 页面由用户维护。只区分本次新交付的独立 SDK，保留原始 gaps 和 review。
function newStopExport(before: Report, after: Report) {
  if (before.rows.some((row) => row.client === stopClient)) return undefined
  const candidates = after.rows.filter((row) => row.client === stopClient)
  const [row] = candidates
  if (candidates.length !== 1 || !row || row.kind !== 'api' || row.method !== 'POST' || row.path !== stopPath)
    return undefined
  return row.features.length === 1 && row.features[0] === 'CY-015' && testedExport(row, after.trace)
    ? row
    : undefined
}

function addedDebt(before: Report, after: Report, stop: Row | undefined) {
  const errors = [...after.errors]
  for (const name of ['remaining', 'staticOnly', 'review'] as const) {
    const previous = new Set(before[name])
    if (stop && name === 'review') previous.add(stopReview)
    for (const item of after[name]) if (!previous.has(item)) errors.push(name + ' 新增 ' + item)
  }
  return errors
}

export function regressions(before: Report, after: Report) {
  const stop = newStopExport(before, after)
  const errors = addedDebt(before, after, stop)
  const current = expand(after.rows)
  // 先匹配已有实证，最后处理待补项。每项只能消费一次。
  const old = expand(before.rows).sort((a, b) => Number(gap(a.row)) - Number(gap(b.row)))
  for (const { id, row } of old) {
    const index = current.findIndex((item) => item.id === id && preserves(row, item.row))
    if (index < 0) errors.push('覆盖倒退 ' + describe(id, row))
    else current.splice(index, 1)
  }
  for (const { id, row } of current)
    if (row !== stop && gap(row)) errors.push('新增缺口 ' + describe(id, row))
  return errors
}

const read = (file: string) => readFileSync(file, 'utf8')

function manifests(root: string) {
  return ['ic', 'cy', 'jm', 'shared'].flatMap((domain) => {
    const file = 'apps/web/lib/business-api/coverage/' + domain + '.json'
    return JSON.parse(read(join(root, file))) as Operation[]
  })
}

function report(root: string) {
  const dir = freshReport(root)
  const coverage = JSON.parse(read(join(dir, 'coverage.json'))) as {
    operations: Operation[]
    gaps: Operation[]
    remaining: string[]
  }
  const evidence = JSON.parse(read(join(dir, 'evidence.json'))) as Omit<Report, 'rows' | 'remaining'> & {
    evidence: Evidence[]
  }
  assert.deepEqual(coverage.operations, manifests(root), dir + ' 与版本登记不一致')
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
  const { review, staticOnly, errors, trace } = evidence
  assert(Array.isArray(trace))
  return { rows, review, staticOnly, errors, trace, remaining: coverage.remaining, routes: readRoutes(root) }
}

function scan(original: string, rows: Row[]) {
  const files = globSync('apps/web/{app,public,lib}/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html,htm}')
  const issues: string[] = []
  const legacy: string[] = []
  for (const path of files.sort()) {
    if (!statSync(path).isFile()) continue
    const source = read(path)
    const file = join(original, path)
    const before = existsSync(file) ? read(file) : ''
    issues.push(...inspectSource(path, source, rows, before, legacy))
  }
  return { issues, legacy }
}

function audit(original: string) {
  const before = report(original)
  const after = report('.')
  const { issues, legacy } = scan(original, after.rows)
  const { errors: interfaceErrors, ...interfaces } = checkInterfaces(before, after)
  const errors = [...regressions(before, after), ...issues, ...interfaceErrors]
  const { remaining, review, staticOnly } = after
  return {
    base: baseline,
    errors,
    gaps: after.rows.filter(gap),
    remaining,
    staticOnly,
    review,
    legacy,
    mounted: after.routes.length,
    interfaces,
  }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2, '仅支持锁定原始提交，不能传入对照版本或缓存')
  const output = '.cache/api-guard.json'
  rmSync(output, { force: true })
  const result = withOriginal(audit)
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n')
  const { base, errors, gaps, remaining, staticOnly, review, legacy, mounted, interfaces } = result
  console.log({
    base,
    mounted,
    errors: errors.length,
    gaps: gaps.length,
    remaining: remaining.length,
    staticOnly: staticOnly.length,
    review: review.length,
    legacy,
    unmatchedRoutes: interfaces.unmatchedRoutes.length,
    unmatchedClients: interfaces.unmatchedClients.length,
    multiple: interfaces.multiple.length,
  })
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
}
