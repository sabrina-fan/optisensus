import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { dirname, join } from 'node:path'
import type { Operation } from './business-api-coverage.mts'
import { matches } from './business-api-probes.mts'
import {
  assertion,
  bindings,
  hasAssertion,
  liveCalls,
  nodes,
  scopes,
  shadows,
  trusted,
} from './business-api-test-assertions.mts'

function localHelpers(body: SgNode, scope: SgNode, helpers: Map<string, SgNode>) {
  const declarations = [...nodes(scope, 'function_declaration'), ...nodes(scope, 'variable_declarator')]
  for (const declaration of declarations) {
    const name = declaration.field('name')?.text()
    const fn = declaration.kind() === 'function_declaration' ? declaration : declaration.field('value')
    if (!name || !fn || !scopes.has(String(fn.kind()))) continue
    const owner = declaration.ancestors().find((node) => scopes.has(String(node.kind())))
    if (owner && owner.id() !== body.id()) continue
    helpers.set(name, fn)
  }
}

function calledHelpers(body: SgNode, root: SgNode, calls: SgNode[]) {
  const helpers = new Map<string, SgNode>()
  for (const scope of [root, body]) localHelpers(body, scope, helpers)
  const reached = new Set<SgNode>()
  const all = [...calls]
  for (const call of all) {
    const helper = helpers.get(call.field('function')?.text() ?? '')
    if (!helper || reached.has(helper)) continue
    reached.add(helper)
    all.push(...liveCalls(helper))
  }
  return all
}

function namedChildren(node: SgNode) {
  return node.children().filter((child) => child.isNamed())
}

function tableCalls(callback: SgNode, calls: SgNode[]) {
  const targets: string[] = []
  for (const loop of callback.ancestors().filter((node) => node.kind() === 'for_in_statement')) {
    const left = loop.field('left')
    const right = loop.field('right')
    if (left?.kind() !== 'array_pattern' || !right) continue
    const rows =
      nodes(right, 'array')[0]
        ?.children()
        .filter((node) => node.kind() === 'array') ?? []
    for (const [index, id] of namedChildren(left).entries()) {
      if (!calls.some((call) => call.field('function')?.text() === id.text()) || shadows(callback, id.text()))
        continue
      targets.push(...columnTargets(rows, index))
    }
  }
  return targets
}

function columnTargets(rows: SgNode[], index: number) {
  return rows.flatMap((row) => {
    const target = namedChildren(row)[index]
    return target?.kind() === 'member_expression' ? [target.text()] : []
  })
}

type Context = { root: SgNode; imported: ReturnType<typeof bindings>; business: boolean; path: string }

function instanceMethods(factory: SgNode, targets: string[], key: string, clients: Set<string>) {
  const result = factory.parent()
  if (!result) return
  if (result.kind() === 'member_expression' && result.parent()?.field('function')?.id() === result.id()) {
    const member = result.field('property')?.text()
    if (member) clients.add(key + '.' + member)
  }
  if (result.kind() === 'variable_declarator')
    collectCalls(result.field('name')?.text(), targets, key, clients)
}

function collectCalls(instance: string | undefined, targets: string[], key: string, clients: Set<string>) {
  for (const target of targets) {
    const [owner, member, ...rest] = target.split('.')
    if (owner === instance && member && !rest.length) clients.add(key + '.' + member)
  }
}

function invocationKey(invoked: string, callback: SgNode, context: Context) {
  const [alias = '', ...parts] = invoked.split('.')
  const dep = context.imported.get(alias)
  if (!dep) return
  const domain = /^apps\/web\/lib\/business-api\/(\w+)\.ts$/u.exec(join(dirname(context.path), dep.spec))?.[1]
  if (!domain || shadows(callback, alias)) return
  if (dep.name !== '*') parts.unshift(dep.name)
  return parts.length === 2 ? [domain, ...parts].join('.') : undefined
}

function clientsOf(context: Context, callback: SgNode, calls: SgNode[], reached: SgNode[]) {
  const clients = new Set<string>()
  if (!context.business) return clients
  const targets = reached.map((call) => call.field('function')?.text() ?? '')
  targets.push(...tableCalls(callback, calls))
  for (const invoked of targets) {
    const key = invocationKey(invoked, callback, context)
    if (!key) continue
    clients.add(key)
    for (const factory of reached.filter((call) => call.field('function')?.text() === invoked))
      instanceMethods(factory, targets, key, clients)
  }
  return clients
}

function analyzeCase(call: SgNode, callback: SgNode, context: Context) {
  const { root, imported, business } = context
  const calls = liveCalls(callback)
  const reached = calledHelpers(callback, root, calls)
  const clients = clientsOf(context, callback, calls, reached)
  const browser = calls.some((entry) =>
    /^(?:page\.|chromium\.|browser\.)/u.test(entry.field('function')?.text() ?? ''),
  )
  const scenario =
    browser ||
    reached.some((entry) => {
      const fn = entry.field('function')?.text() ?? ''
      const dep = imported.get(fn.split('.')[0]!)
      return fn === 'import' || !!dep?.spec.startsWith('.') || fn.startsWith('page.')
    })
  return {
    line: call.range().start.line + 1,
    callback,
    imported,
    calls,
    clients,
    business,
    browser,
    scenario,
  }
}

function testCallback(call: SgNode, names: Set<string>) {
  const name = call.field('function')?.text() ?? ''
  if (!['test', 'it'].includes(name) || !names.has(name)) return
  const args = call.field('arguments')?.children() ?? []
  if (args.some((arg) => arg.kind() === 'object' && /\b(?:skip|todo):\s*true/u.test(arg.text()))) return
  return args.find((arg) => ['arrow_function', 'function_expression'].includes(String(arg.kind())))
}

export function cases(source: string, path: string) {
  const root = parse(Lang.TypeScript, source).root()
  const names = trusted(root, path)
  const imported = bindings(root)
  const business = [...imported.values()].some((dep) => dep.spec.includes('/business-api/'))
  return liveCalls(root).flatMap((call) => {
    const callback = testCallback(call, names)
    if (!callback || !hasAssertion(callback, root, path, new Set())) return []
    return [analyzeCase(call, callback, { root, imported, business, path })]
  })
}

export function testEvidence(source: string, path = '') {
  return cases(source, path).map((c) => c.line)
}

type Target = { file: string; group: string | undefined; name: string; location: string | undefined }
type TestCase = ReturnType<typeof cases>[number]

function isTarget(call: SgNode, test: TestCase, path: string, target: Target) {
  const [alias = '', method, ...tail] = (call.field('function')?.text() ?? '').split('.')
  const dep = test.imported.get(alias)
  if (!dep || shadows(test.callback, alias)) return false
  const file = join(dirname(path), dep.spec)
  if (dep.name === '*') return namespaceCall(file, method, tail, target)
  if (tail.length) return false
  return method
    ? namedCall(dep.name, method, file, target)
    : file === target.location && dep.name === target.name
}

function namespaceCall(file: string, method: string | undefined, tail: string[], target: Target) {
  return file === target.file && method === target.group && tail.length === 1 && tail[0] === target.name
}

function namedCall(name: string, method: string, file: string, target: Target) {
  return file === target.file && name === target.group && method === target.name
}

function checkedSubject(check: SgNode) {
  return nodes(check, 'call_expression')
    .find((item) => /^(?:expect|assert(?:\.\w+)?)$/u.test(item.field('function')?.text() ?? ''))
    ?.field('arguments')
    ?.children()
    .find((item) => item.isNamed())
}

function checked(call: SgNode, checks: SgNode[]) {
  const variable = call.ancestors().find((item) => item.kind() === 'variable_declarator')
  const result = variable?.field('name')?.text()
  return checks.some((check) => {
    const subject = checkedSubject(check)
    if (!subject) return false
    if (nodes(subject, 'call_expression').some((item) => item.id() === call.id())) return true
    return (
      result &&
      variable &&
      variable.range().end.index < check.range().start.index &&
      nodes(subject, 'identifier').some((item) => item.text() === result)
    )
  })
}

function serveRoute(call: SgNode) {
  const fields =
    call
      .field('arguments')
      ?.children()
      .find((item) => item.kind() === 'object')
      ?.children() ?? []
  const field = (key: string) =>
    fields
      .find((item) => item.field('key')?.text() === key)
      ?.field('value')
      ?.text()
  return {
    method: field('method')?.match(/^['"](\w+)['"]/u)?.[1],
    url: field('url')?.match(/^['"]([^'"]+)['"]$/u)?.[1],
  }
}

function routeMismatch(calls: SgNode[], row: Operation) {
  const routes = calls.filter((call) => call.field('function')?.text() === 'serve').map(serveRoute)
  return (
    routes.length &&
    routes.every((route) => route.url && route.method) &&
    !routes.some((route) => matches(row, { client: row.client, method: route.method!, path: route.url! }))
  )
}

// 仅记录静态可追溯的调用与返回值断言。网页操作、间接助手和真实出站请求分别报告。
export function linkedTests(
  tests: ReturnType<typeof cases>,
  path: string,
  row: Operation,
  location?: string,
  errors?: Set<string>,
) {
  const [domain, group, name, member] = row.client.split('.')
  if (!name || member) return []
  const target = { file: 'apps/web/lib/business-api/' + domain + '.ts', group, name, location }
  return tests.flatMap((test) => {
    const { line, callback, calls } = test
    if (!callback.text().includes(name)) return []
    const targets = calls.filter((call) => isTarget(call, test, path, target))
    const checks = calls.filter(assertion)
    if (!targets.some((call) => checked(call, checks))) return []
    if (routeMismatch(calls, row)) {
      errors?.add(
        '测试路径或动词不符 ' + path + ':' + line + ' ' + row.client + ' ' + row.method + ' ' + row.path,
      )
      return []
    }
    return [line]
  })
}

export function operationTests(source: string, path: string, row: Operation) {
  return linkedTests(cases(source, path), path, row)
}
