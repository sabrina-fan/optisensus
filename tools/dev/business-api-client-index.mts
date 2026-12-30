import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { dirname, join } from 'node:path'
import { grantAddress } from './business-api-client-grants.mts'

export type Definition = {
  path: string
  line: number
  calls: string[]
  strings: string[]
  network: boolean
  parameterFetch: boolean
  direct: { path: string; method: string | undefined }[]
}
const find = (n: SgNode, kind: string) => n.findAll({ rule: { kind } })
const transport = /^(?:(?:window|globalThis)\.)?(?:fetch|EventSource|XMLHttpRequest|WebSocket)$/u

type Index = {
  groups: Map<string, string>
  definitions: Map<string, Definition>
  aliases: Map<string, string>
}

type ModuleInfo = {
  path: string
  imports: Map<string, string>
  bindings: Map<string, string>
  localExports: { name: string; exported: string }[]
}

function requestMethod(call: SgNode) {
  if (!call.field('function')?.text().endsWith('fetch')) return undefined
  const options = call
    .field('arguments')
    ?.children()
    .filter((item) => item.isNamed() && item.kind() !== 'comment')[1]
  if (!options) return 'GET'
  if (options.kind() !== 'object' || options.children().some((item) => item.kind() === 'spread_element'))
    return undefined
  const field = options.children().find((item) => (item.field('key') ?? item).text() === 'method')
  if (!field) return 'GET'
  const value = field.field('value')
  return value?.kind() === 'string' ? value.text().slice(1, -1) : undefined
}

function directRequests(node: SgNode) {
  return find(node, 'call_expression').flatMap((call) => {
    if (!transport.test(call.field('function')?.text() ?? '')) return []
    const url = call
      .field('arguments')
      ?.children()
      .find((item) => item.isNamed())
    if (!url) return []
    const target =
      url.kind() === 'string' ? url.text().slice(1, -1) : grantAddress(url, node) ? '{grantUrl}' : undefined
    return target ? [{ path: target, method: requestMethod(call) }] : []
  })
}

function definition(node: SgNode, path: string, imports: Map<string, string>): Definition {
  const calls = [...find(node, 'call_expression'), ...find(node, 'new_expression')].map(
    (n) => (n.field('function') ?? n.field('constructor'))?.text() ?? '',
  )
  const injected = find(node, 'required_parameter')
    .filter((n) => n.field('value')?.text() === 'fetch')
    .map((n) => n.field('pattern')?.text())
  const params = node
    .field('parameters')
    ?.children()
    .map((p) => p.field('pattern')?.text())
  const parameterFetch = find(node, 'call_expression').some((c) => {
    const first = c
      .field('arguments')
      ?.children()
      .find((n) => n.isNamed())
    return (
      c.field('function')?.text() === 'fetch' &&
      first?.kind() === 'identifier' &&
      params?.includes(first.text())
    )
  })
  const direct = directRequests(node)
  const aliases = find(node, 'ternary_expression').flatMap((n) =>
    find(n, 'identifier')
      .map((i) => i.text())
      .filter((id) => imports.has(id)),
  )
  return {
    path,
    line: node.range().start.line + 1,
    direct,
    calls: [...calls, ...aliases].flatMap((call) => {
      const [name = '', member] = call.split('.')
      const target = imports.get(name)
      return member && !target ? [] : [(target ?? path) + '#' + (member ?? name)]
    }),
    strings: find(node, 'string_fragment').map((n) => n.text()),
    network: calls.some((c) => transport.test(c) || injected.includes(c)),
    parameterFetch,
  }
}

function collectExports(statement: SgNode, info: ModuleInfo, aliases: Index['aliases'], target?: string) {
  for (const item of find(statement, 'export_specifier')) {
    const name = item.field('name')?.text()
    if (!name) continue
    const exported = item.field('alias')?.text() ?? name
    if (target) aliases.set(info.path + '#' + exported, target + '#' + name)
    else info.localExports.push({ name, exported })
  }
}

function recordImport(statement: SgNode, info: ModuleInfo, state: Index) {
  const spec = statement.field('source')?.text().slice(1, -1)
  if (!spec?.startsWith('.')) return
  const target = join(dirname(info.path), spec)
  const domain = /\/business-api\/(\w+)\.ts$/u.exec(info.path)?.[1]
  for (const id of find(statement, 'identifier')) {
    info.imports.set(id.text(), target)
    if (domain && statement.kind() === 'export_statement') state.groups.set(domain + '.' + id.text(), target)
  }
  recordImportNames(statement, info, target)
  collectExports(statement, info, state.aliases, target)
}

function recordImportNames(statement: SgNode, info: ModuleInfo, target: string) {
  for (const item of find(statement, 'import_specifier')) {
    const imported = item.field('name')?.text()
    const local = item.field('alias')?.text() ?? imported
    if (imported && local) info.bindings.set(local, target + '#' + imported)
  }
}

function recordMember(member: SgNode, node: SgNode, info: ModuleInfo, prefix: string, state: Index) {
  const key = member.field('name') ?? member.field('key')
  if (member.kind() === 'shorthand_property_identifier') {
    const local = [...find(node, 'variable_declarator'), ...find(node, 'function_declaration')].find(
      (item) => item.field('name')?.text() === member.text(),
    )
    state.definitions.set(prefix + member.text(), definition(local ?? member, info.path, info.imports))
  }
  if (key) state.definitions.set(prefix + key.text(), definition(member, info.path, info.imports))
}

function recordDefinition(node: SgNode, info: ModuleInfo, state: Index) {
  const name = node.field('name')?.text()
  if (
    !name ||
    node
      .ancestors()
      .some((parent) => parent.kind() === 'function_declaration' || parent.kind() === 'arrow_function')
  )
    return
  const key = info.path + '#' + name
  state.definitions.set(key, definition(node, info.path, info.imports))
  for (const statement of find(node, 'return_statement')) {
    const object = statement.children().find((item) => item.kind() === 'object')
    if (!object) continue
    for (const member of object.children()) recordMember(member, node, info, key + '.', state)
  }
}

function collectModule(state: Index, path: string, source: string) {
  const root = parse(Lang.TypeScript, source).root()
  const info: ModuleInfo = { path, imports: new Map(), bindings: new Map(), localExports: [] }
  for (const statement of root.children()) {
    if (statement.kind() === 'expression_statement') {
      const def = definition(statement, path, info.imports)
      if (def.network) state.definitions.set(path + '#@' + statement.range().start.index, def)
    }
    if (statement.kind() === 'export_statement' && !statement.field('source'))
      collectExports(statement, info, state.aliases)
    recordImport(statement, info, state)
  }
  for (const node of [...find(root, 'function_declaration'), ...find(root, 'variable_declarator')])
    recordDefinition(node, info, state)
  for (const { name, exported } of info.localExports)
    state.aliases.set(path + '#' + exported, info.bindings.get(name) ?? path + '#' + name)
}

export function index(files: Map<string, string>) {
  const state: Index = { groups: new Map(), definitions: new Map(), aliases: new Map() }
  for (const [path, source] of files) collectModule(state, path, source)
  const { groups, definitions, aliases } = state
  function resolveAlias(key: string, seen = new Set<string>()): Definition | undefined {
    const next = aliases.get(key)
    if (!next || seen.has(key)) return definitions.get(key)
    seen.add(key)
    return resolveAlias(next, seen)
  }
  for (const [from] of aliases) {
    const target = resolveAlias(from)
    if (target) definitions.set(from, target)
  }
  return { groups, definitions }
}

export function chain(definitions: Map<string, Definition>, start: string) {
  const pending = new Set([start])
  const result: Definition[] = []
  for (const key of pending) {
    const def = definitions.get(key)
    if (!def) continue
    result.push(def)
    for (const next of def.calls) pending.add(next)
  }
  return result
}
