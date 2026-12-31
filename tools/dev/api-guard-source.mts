import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { checkRequests } from './business-api-coverage-requests.mts'
import { nodes, nodeName, owner } from './business-api-media-ast.mts'
import { matches } from './business-api-probes.mts'

export type Binding = { locations: string[]; client: string; method: string; path: string }
const transport = /^(?:fetch|XMLHttpRequest|EventSource|WebSocket|sendBeacon|WebTransport|axios)$/u
const endpoint = /\/(?:api|v1)(?:\/|[?#]|$)/u
const generatedContracts = 'apps/web/lib/business-api/generated/contracts.ts'
const generatedHeader = '// 由 node tools/dev/api-types.mts --write 生成。'
const line = (node: SgNode) => node.range().start.line + 1
const value = (node: SgNode) => node.text().slice(1, -1)

function requestRef(node: SgNode) {
  if (!transport.test(node.text())) return false
  if (
    node
      .ancestors()
      .some((n) => ['type_query', 'property_signature', 'type_annotation'].includes(String(n.kind())))
  )
    return false
  if (node.kind() !== 'string_fragment') return true
  return ['subscript_expression', 'pair_pattern'].includes(String(node.parent()?.parent()?.kind()))
}

function references(root: SgNode) {
  const kinds = [
    'identifier',
    'property_identifier',
    'shorthand_property_identifier_pattern',
    'shorthand_property_identifier',
    'string_fragment',
  ]
  return root
    .findAll({ rule: { any: kinds.map((kind) => ({ kind })), regex: transport.source } })
    .filter(requestRef)
}

function directCall(ref: SgNode) {
  const parent = ref.parent()
  return parent?.kind() === 'call_expression' && parent.field('function')?.text() === 'fetch'
    ? parent
    : undefined
}

function operands(node: SgNode | null | undefined) {
  return node?.children().filter((n) => n.isNamed() && n.kind() !== 'comment') ?? []
}

function literalMethod(options: SgNode | undefined) {
  if (!options) return 'GET'
  if (options.kind() !== 'object') return undefined
  const fields = operands(options)
  if (fields.some((n) => n.kind() !== 'pair' || n.field('key')?.kind() === 'computed_property_name'))
    return undefined
  const methods = fields.filter((n) => n.field('key')?.text().replace(/['"]/gu, '') === 'method')
  if (!methods.length) return 'GET'
  const method = methods[0]?.field('value')
  return methods.length === 1 && method?.kind() === 'string' ? value(method) : undefined
}

function literalRequest(call: SgNode, bindings: Binding[]) {
  const [url, options] = operands(call.field('arguments'))
  if (url?.kind() !== 'string') return undefined
  const method = literalMethod(options)
  if (method === undefined) return undefined
  return bindings.find((row) => matches(row, { client: row.client, method, path: value(url) }))
}

// 路由转发与守卫的例外限定到已有调用。其他页面例外复用双向检查的一次性登记。
const adapters = new Map([
  ['apps/web/app/admin/bundles/api/[[...path]]/route.ts', 'forward'],
  ['apps/web/app/api/ic/director/actor/route.ts', 'timedFetch'],
  ['apps/web/app/api/status/route.ts', 'GET'],
])

function adapter(path: string, ref: SgNode) {
  const name = owner(ref)?.field('name')?.text()
  if (directCall(ref) && name && adapters.get(path) === name) return true
  if (path !== 'apps/web/lib/workbench-access-guard.ts') return false
  return name === 'guardFetch' || name === 'installAccessGuard'
}

function signature(node: SgNode) {
  const names = node
    .ancestors()
    .filter((n) =>
      ['function_declaration', 'variable_declarator', 'method_definition'].includes(String(n.kind())),
    )
    .map(nodeName)
  return JSON.stringify([names, node.text()])
}

function site(ref: SgNode) {
  return directCall(ref) ?? ref.parent()?.parent() ?? ref
}

function exceptions(path: string, source: string) {
  try {
    return new Set(checkRequests(path, source).map((row) => row.line))
  } catch {
    return new Set<number>()
  }
}

function movedForwarder(call: SgNode, prior: SgNode) {
  const target = call
    .field('arguments')
    ?.children()
    .find((part) => part.isNamed())
    ?.text()
  if (!target || call.parent()?.parent()?.text() !== 'send: (init) => fetch(' + target + ', init)')
    return false
  const wrapper = call.ancestors().find((part) => part.kind() === 'call_expression')
  if (wrapper?.field('function')?.text() !== 'forwardBusiness') return false
  return references(prior).some((ref) => {
    const old = directCall(ref)
      ?.field('arguments')
      ?.children()
      .find((part) => part.isNamed())
    return old?.text() === target
  })
}

function consume(previous: string[], key: string) {
  const index = previous.indexOf(key)
  if (index < 0) return false
  previous.splice(index, 1)
  return true
}

function bindingsAt(path: string, ref: SgNode, functions: SgNode[], rows: Binding[]) {
  const fn = owner(ref)
  if (!fn || functions.find((n) => line(n) === line(fn))?.id() !== fn.id()) return []
  return rows.filter((row) => row.locations.includes(path + ':' + line(fn)))
}

function uniqueRequest(ref: SgNode, refs: SgNode[], bound: Binding[]) {
  const call = directCall(ref)
  const matched = call && literalRequest(call, bound)
  if (!matched) return false
  const fn = owner(ref)
  return !refs.some((other) => {
    if (other.id() === ref.id() || owner(other)?.id() !== fn?.id()) return false
    const next = directCall(other)
    return next && literalRequest(next, [matched])
  })
}

function allowedForwarder(path: string, ref: SgNode, allowed: Set<number>, prior: SgNode) {
  const call = directCall(ref)
  return call && allowed.has(line(ref)) && path.endsWith('-proxy.ts') && movedForwarder(call, prior)
}

function inspectRequests(path: string, root: SgNode, prior: SgNode, rows: Binding[]) {
  const refs = references(root)
  if (!refs.length) return []
  const allowed = exceptions(path, root.text())
  const previous = references(prior).map((ref) => signature(site(ref)))
  const functions = nodes(root, 'function_declaration')
  return refs.flatMap((ref) => {
    const call = directCall(ref)
    const bound = bindingsAt(path, ref, functions, rows)
    if (consume(previous, signature(site(ref)))) {
      if (allowed.has(line(ref)) || adapter(path, ref)) return []
      if (bound.length && (call || ref.parent()?.kind() === 'required_parameter')) return []
    }
    if (allowedForwarder(path, ref, allowed, prior)) return []
    if (uniqueRequest(ref, refs, bound)) return []
    return [path + ':' + line(ref) + ' 未登记请求或绕过共享 API ' + ref.text()]
  })
}

function jsonBlock(block: SgNode) {
  const tag = block.children()[0]
  const type = tag && nodes(tag, 'attribute').find((attr) => attributeName(attr) === 'type')
  return type && /^application\/(?:ld\+)?json$/iu.test(nodes(type, 'attribute_value')[0]?.text().trim() ?? '')
}

function attributeName(attr: SgNode) {
  return attr.children()[0]?.text().toLowerCase() ?? ''
}

function htmlErrors(path: string, source: string) {
  const root = parse(Lang.Html, source).root()
  const errors: string[] = []
  function script(node: SgNode) {
    const js = parse(Lang.JavaScript, node.text()).root()
    for (const ref of [...references(js), ...paths(js), ...wrapperCalls(js)])
      errors.push(path + ':' + (line(node) + line(ref) - 1) + ' 独立页面绕过共享 API ' + ref.text())
  }
  for (const block of nodes(root, 'script_element')) {
    if (jsonBlock(block)) continue
    for (const body of nodes(block, 'raw_text')) script(body)
  }
  for (const attr of nodes(root, 'attribute')) {
    const name = attributeName(attr)
    const content = nodes(attr, 'attribute_value')[0]
    if (!content) continue
    if (name.startsWith('on') || /^javascript:/iu.test(content.text())) script(content)
    if (
      ['action', 'formaction', 'href', 'src', 'poster', 'data'].includes(name) &&
      endpoint.test(content.text())
    )
      errors.push(path + ':' + line(content) + ' 独立页面直接使用业务地址')
  }
  return errors
}

function paths(root: SgNode) {
  return nodes(root, 'string_fragment').filter(
    (n) =>
      endpoint.test(n.text()) &&
      n.parent()?.parent()?.kind() !== 'literal_type' &&
      !['import_statement', 'export_statement'].includes(String(n.parent()?.parent()?.kind())),
  )
}

export function inspectSource(
  path: string,
  source: string,
  rows: Binding[],
  before = '',
  legacy: string[] = [],
) {
  if (path === generatedContracts)
    return source.trimStart().startsWith(generatedHeader) ? [] : [path + ':1 生成的类型契约缺少来源声明']
  if (/\.html?$/iu.test(path)) return htmlErrors(path, source)
  const lang = path.endsWith('x') ? Lang.Tsx : Lang.TypeScript
  const root = parse(lang, source).root()
  const prior = before === source ? root : parse(lang, before).root()
  const errors = inspectRequests(path, root, prior, rows)
  errors.push(...inspectWrappers(path, root, prior, legacy, rows))
  errors.push(...inspectPaths(path, root, prior, rows))
  return errors
}

function inspectPaths(path: string, root: SgNode, prior: SgNode, rows: Binding[]) {
  const key = (part: SgNode) => signature(part.parent()?.parent() ?? part)
  const previous = paths(prior).map(key)
  return paths(root).flatMap((part) => {
    if (!path.startsWith('apps/web/public/') && consume(previous, key(part))) return []
    const fn = owner(part)
    if (
      fn &&
      rows.some(
        (row) => row.locations.includes(path + ':' + line(fn)) && matches(row, { ...row, path: part.text() }),
      )
    )
      return []
    return [path + ':' + line(part) + ' 未登记业务地址 ' + part.text()]
  })
}

// 传输函数允许客户端调用，页面只调用业务方法。别名以实际 import 绑定为准。
const lowLevel = new Map([
  ['remake-http', 'requestJson'],
  ['image-creation-http', 'requestImageJson'],
  ['video-generation-http', 'send'],
  ['narration-request', 'requestNarration'],
  ['book-studio-client-request', 'requestObject'],
])

function importedTransport(statement: SgNode) {
  const file = statement
    .field('source')
    ?.text()
    .slice(1, -1)
    .split('/')
    .at(-1)
    ?.replace(/\.[jt]s$/u, '')
  return lowLevel.get(file ?? '')
}

function wrapperCalls(root: SgNode) {
  const names = new Set<string>()
  for (const statement of nodes(root, 'import_statement')) {
    const method = importedTransport(statement)
    if (!method) continue
    for (const spec of nodes(statement, 'import_specifier')) {
      if (nodeName(spec) === method) names.add(spec.field('alias')?.text() ?? method)
    }
    for (const ns of nodes(statement, 'namespace_import'))
      names.add(nodes(ns, 'identifier')[0]?.text() + '.' + method)
  }
  if (!names.size) return []
  return nodes(root, 'call_expression').filter((call) => names.has(call.field('function')?.text() ?? ''))
}

function registeredWrapper(path: string, call: SgNode, calls: SgNode[], rows: Binding[]) {
  const fn = owner(call)
  if (!fn) return false
  const bound = rows.filter((row) => row.locations[0] === path + ':' + line(fn))
  return literalRequest(call, bound) && calls.filter((other) => owner(other)?.id() === fn.id()).length === 1
}

function inspectWrappers(path: string, root: SgNode, prior: SgNode, legacy: string[], rows: Binding[]) {
  const calls = wrapperCalls(root)
  if (!calls.length) return []
  const previous = wrapperCalls(prior).map(signature)
  const library = path.startsWith('apps/web/lib/') && !path.endsWith('x')
  return calls.flatMap((call) => {
    const existing = consume(previous, signature(call))
    if (library && (existing || registeredWrapper(path, call, calls, rows))) return []
    const item = path + ':' + line(call) + ' 页面直调底层传输 ' + call.field('function')?.text()
    if (existing) legacy.push(item)
    return [item]
  })
}
