import { existsSync } from 'node:fs'
import type { Operation } from './business-api-coverage.mts'
import { responseFields, type Media } from './business-api-media.mts'
import { read } from './business-api-test-assertions.mts'
import { cases, linkedTests } from './business-api-test-calls.mts'
import { matchMedia, pageGraph } from './business-api-page-graph.mts'

export { operationTests, testEvidence } from './business-api-test-calls.mts'
export { hostEntry, matchMedia, pageGraph } from './business-api-page-graph.mts'

type Cases = ReturnType<typeof cases>
type Graph = ReturnType<typeof pageGraph>
type Audit = {
  rows: Operation[]
  sources: Record<string, string[]>
  dependencies: Record<string, string[]>
  playbackSources: ReadonlySet<string>
  graph: Graph
  tests: Map<string, Cases>
  errors: Set<string>
  matched: Map<Operation, Media>
}

function testCases(test: string, tests: Audit['tests']) {
  if (
    test &&
    !tests.has(test) &&
    /^apps\/(web|api)\/test\/[^\\]+$/u.test(test) &&
    !test.includes('..') &&
    existsSync(test)
  )
    tests.set(test, cases(read(test), test))
  return tests.get(test) ?? []
}

function clientScenario(candidates: Cases) {
  return candidates.some((item) => item.business) && !candidates.some((item) => item.browser)
}

function relatedCall(
  invoked: Set<string>,
  dependencies: Audit['dependencies'],
  location: string | undefined,
) {
  return location && [...invoked].some((key) => dependencies[key]?.includes(location))
}

function checkClientTest(
  row: Operation,
  candidates: Cases,
  operationLines: number[],
  location: string | undefined,
  context: Audit,
) {
  const { client, test } = row
  const { dependencies, errors } = context
  const invoked = new Set(candidates.flatMap((item) => [...item.clients]))
  const related = relatedCall(invoked, dependencies, location)
  const direct = invoked.has(client)
  if (!client || operationLines.length) return { related, direct }
  if (candidates.length && !invoked.size && !candidates.some((item) => item.scenario))
    errors.add('测试缺少业务调用或页面场景 ' + test + ' ' + client)
  const clientTest = clientScenario(candidates)
  if ((invoked.size || clientTest) && !direct && !related)
    errors.add('测试未关联客户端 ' + test + ' ' + client)
  return { related, direct }
}

function signedRead(row: Operation, read: Media, context: Audit) {
  if (!read.issuer) return true
  const { entry, client } = row
  const { graph, rows } = context
  return rows.some(
    (other) =>
      other.client === client &&
      other.path.startsWith('/api/') &&
      other.kind === 'api' &&
      graph.samePage(entry, other.entry) &&
      graph.reaches(other.entry, read.issuer!) &&
      (read.endpoint
        ? other.path.endsWith(read.endpoint)
        : /(?:read-grant|video-read-grant)/iu.test(other.path)),
  )
}

function matchesField(read: Media, field: string, client: string, source: string | undefined, graph: Graph) {
  return (
    read.field === field ||
    (field === 'playback.url' && !!source && graph.reaches(source, 'playback')) ||
    (field.endsWith('Url') && !read.field && /(?:layout-preview|final|library|preview)/iu.test(client))
  )
}

function readsUrl(graph: Graph, source: string | undefined) {
  return !!source && graph.reaches(source, 'playback') && graph.reaches(source, 'url')
}

function hasPlayback(row: Operation, read: Media, context: Audit, name: string) {
  const { client } = row
  const { sources, graph, playbackSources } = context
  const source = sources[client]?.[0]?.split(':')[0]
  const returns = source ? responseFields(source, name) : new Set<string>()
  if (!signedRead(row, read, context)) return false
  return (
    playbackSources.has(client) ||
    readsUrl(graph, source) ||
    [...returns].some((field) => matchesField(read, field, client, source, graph)) ||
    (read.endpoint === '/frames' && read.issuer === 'visionRequest')
  )
}

function checkMedia(row: Operation, read: Media, context: Audit) {
  const { entry, client } = row
  const { graph, rows, sources, errors } = context
  const name = client.split('.').at(-1)!
  const playback = hasPlayback(row, read, context, name)
  const issuer = rows.some(
    (other) =>
      other.kind === 'api' &&
      other.client === client &&
      other.path.startsWith('/api/') &&
      other.features.some((id) => row.features.includes(id)) &&
      graph.samePage(entry, other.entry) &&
      graph.reaches(other.entry, name) &&
      (playback || /(?:grant|access|preview|playback|media|read-url)/iu.test(other.path + ' ' + name)),
  )
  if (!sources[client]?.length || !issuer) errors.add('媒体缺少对应授权来源 ' + entry + ' ' + client)
}

function checkEntry(row: Operation, context: Audit, location: string | undefined) {
  const { entry, client } = row
  const { graph, errors, matched } = context
  if (entry && !graph.edges.has(entry)) {
    errors.add('页面未引用 ' + entry)
    return
  }
  const read = matched.get(row)
  if (read) return checkMedia(row, read, context)
  if (entry && client) checkReference(row, context, location)
}

function checkReference(
  { entry, client }: Operation,
  { graph, errors }: Audit,
  location: string | undefined,
) {
  const name = client.split('.').at(-1)!
  if (
    !graph.reaches(entry, name) ||
    (location && location.split(':')[0] !== entry && graph.localFunctions.get(entry)?.has(name))
  )
    errors.add('入口未引用 ' + entry + ' ' + client)
}

function testLink(lines: number[], related: boolean) {
  if (lines.length) return 'client-result-static'
  return related ? 'client-call-static' : 'unverified'
}

function scopeOf(test: string, server: boolean) {
  return !test ? 'none' : server ? 'server' : 'web'
}

function evidenceOf(row: Operation, context: Audit) {
  const { entry, client, test } = row
  const { sources, errors, matched } = context
  const server = test.startsWith('apps/api/test/')
  if (server && row.kind !== 'server') errors.add('服务端用例不能证明网页操作 ' + test + ' ' + client)
  const candidates = testCases(test, context.tests)
  const assertions = candidates.map((item) => item.line)
  const location = sources[client]?.[0]
  const operationLines = linkedTests(candidates, test, row, location?.split(':')[0], errors)
  const { related, direct } = checkClientTest(row, candidates, operationLines, location, context)
  if (test && !assertions.length) errors.add('缺少可执行测试断言 ' + test)
  checkEntry(row, context, location)
  return {
    operation: row.operation,
    features: row.features,
    mediaLine: matched.get(row)?.line,
    entry,
    client,
    method: row.method,
    path: row.path,
    locations: sources[client] ?? [],
    test,
    testExecuted: false,
    testScope: scopeOf(test, server),
    clientAssertionLines: operationLines,
    testLink: testLink(operationLines, !!related || direct),
    assertions,
  }
}

export function auditEntries(
  rows: Operation[],
  sources: Record<string, string[]>,
  dependencies: Record<string, string[]> = {},
  playbackSources: ReadonlySet<string> = new Set(),
  directGrants: ReadonlySet<string> = new Set(),
) {
  const graph = pageGraph()
  const tests = new Map<string, ReturnType<typeof cases>>()
  const errors = new Set<string>()
  const { matched, errors: mediaErrors } = matchMedia(graph.media, rows, directGrants)
  for (const error of mediaErrors) errors.add(error)
  const context = { rows, sources, dependencies, playbackSources, graph, tests, errors, matched }
  const evidence = rows.map((row) => evidenceOf(row, context))
  return { evidence, media: graph.media, matched, errors: [...errors] }
}
