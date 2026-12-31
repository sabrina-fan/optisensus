import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { checkRequests } from './business-api-coverage-requests.mts'
import { nodes, nodeName, owner } from './business-api-media-ast.mts'
import { matches } from './business-api-probes.mts'

export type Binding = { locations: string[]; client: string; method: string; path: string }
const transport = /^(?:fetch|XMLHttpRequest|EventSource|WebSocket|sendBeacon|WebTransport|axios)$/u
const endpoint = /\/(?:api|v1)(?:\/|[?#]|$)/u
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

function literalRequest(call: SgNode, bindings: Binding[]) {
  const [url, options] =
    call
      .field('arguments')
      ?.children()
      .filter((n) => n.isNamed() && n.kind() !== 'comment') ?? []
  if (url?.kind() !== 'string' || (options && options.kind() !== 'object')) return false
  const fields = options?.children().filter((n) => n.isNamed() && n.kind() !== 'comment') ?? []
  if (fields.some((n) => n.kind() !== 'pair' || n.field('key')?.kind() === 'computed_property_name'))
    return false
  const methods = fields.filter((n) => n.field('key')?.text().replace(/['"]/gu, '') === 'method')
  const method = methods[0]?.field('value')
  if (methods.length && (methods.length !== 1 || method?.kind() !== 'string')) return false
  return bindings.find((row) =>
    matches(row, { client: row.client, method: method ? value(method) : 'GET', path: value(url) }),
  )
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

function inspectRequests(path: string, root: SgNode, prior: SgNode, rows: Binding[]) {
  const refs = references(root)
  if (!refs.length) return []
  const allowed = exceptions(path, root.text())
  const previous = references(prior).map((ref) => signature(site(ref)))
  const errors: string[] = []
  const functions = nodes(root, 'function_declaration')
  for (const ref of refs) {
    const call = directCall(ref)
    const fn = owner(ref)
    const bound =
      fn && functions.find((n) => line(n) === line(fn))?.id() === fn.id()
        ? rows.filter((row) => row.locations.includes(path + ':' + line(fn)))
        : []
    const key = signature(site(ref))
    const index = previous.indexOf(key)
    if (index >= 0) {
      previous.splice(index, 1)
      if (allowed.has(line(ref)) || adapter(path, ref)) continue
      if (bound.length && (call || ref.parent()?.kind() === 'required_parameter')) continue
    }
    if (call && allowed.has(line(ref)) && path.endsWith('-proxy.ts') && movedForwarder(call, prior)) continue
    const matched = call && bound.length && literalRequest(call, bound)
    if (
      matched &&
      !refs.some((other) => {
        if (other.id() === ref.id() || owner(other)?.id() !== fn?.id()) return false
        const next = directCall(other)
        return next && literalRequest(next, [matched])
      })
    )
      continue
    errors.push(path + ':' + line(ref) + ' 未登记请求或绕过共享 API ' + ref.text())
  }
  return errors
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
    const tag = block.children()[0]
    const type =
      tag && nodes(tag, 'attribute').find((attr) => attr.children()[0]?.text().toLowerCase() === 'type')
    if (type && /^application\/(?:ld\+)?json$/iu.test(nodes(type, 'attribute_value')[0]?.text().trim() ?? ''))
      continue
    for (const body of nodes(block, 'raw_text')) script(body)
  }
  for (const attr of nodes(root, 'attribute')) {
    const name = attr.children()[0]?.text().toLowerCase() ?? ''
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
  if (/\.html?$/iu.test(path)) return htmlErrors(path, source)
  const lang = path.endsWith('x') ? Lang.Tsx : Lang.TypeScript
  const root = parse(lang, source).root()
  const prior = before === source ? root : parse(lang, before).root()
  const errors = inspectRequests(path, root, prior, rows)
  errors.push(...inspectWrappers(path, root, prior, legacy, rows))
  const previous = paths(prior).map((n) => signature(n.parent()?.parent() ?? n))
  for (const part of paths(root)) {
    const key = signature(part.parent()?.parent() ?? part)
    const index = previous.indexOf(key)
    if (index >= 0 && !path.startsWith('apps/web/public/')) {
      previous.splice(index, 1)
      continue
    }
    const fn = owner(part)
    if (
      fn &&
      rows.some(
        (row) => row.locations.includes(path + ':' + line(fn)) && matches(row, { ...row, path: part.text() }),
      )
    )
      continue
    errors.push(path + ':' + line(part) + ' 未登记业务地址 ' + part.text())
  }
  return errors
}

// 传输函数允许客户端调用，页面只调用业务方法。别名以实际 import 绑定为准。
const lowLevel = new Map([
  ['remake-http', 'requestJson'],
  ['image-creation-http', 'requestImageJson'],
  ['video-generation-http', 'send'],
  ['narration-request', 'requestNarration'],
  ['book-studio-client-request', 'requestObject'],
])

function wrapperCalls(root: SgNode) {
  const names = new Set<string>()
  for (const statement of nodes(root, 'import_statement')) {
    const file = statement
      .field('source')
      ?.text()
      .slice(1, -1)
      .split('/')
      .at(-1)
      ?.replace(/\.[jt]s$/u, '')
    const method = lowLevel.get(file ?? '')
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

function inspectWrappers(path: string, root: SgNode, prior: SgNode, legacy: string[], rows: Binding[]) {
  const errors: string[] = []
  const calls = wrapperCalls(root)
  if (!calls.length) return errors
  const previous = wrapperCalls(prior).map(signature)
  for (const call of calls) {
    const item = path + ':' + line(call) + ' 页面直调底层传输 ' + call.field('function')?.text()
    const index = previous.indexOf(signature(call))
    const fn = owner(call)
    if (path.startsWith('apps/web/lib/') && !path.endsWith('x')) {
      if (index >= 0) {
        previous.splice(index, 1)
        continue
      }
      const bound = fn ? rows.filter((row) => row.locations[0] === path + ':' + line(fn)) : []
      if (
        literalRequest(call, bound) &&
        calls.filter((other) => owner(other)?.id() === fn?.id()).length === 1
      )
        continue
    }
    if (
      path === 'apps/web/app/ic-015/remake/remake-replica-speech.ts' &&
      index >= 0 &&
      owner(call)?.field('name')?.text() === 'speechProfiles' &&
      call.text() === "requestJson('/api/workbench', { signal: AbortSignal.timeout(5000) })"
    ) {
      previous.splice(index, 1)
      legacy.push(item)
    } else errors.push(item)
  }
  return errors
}
