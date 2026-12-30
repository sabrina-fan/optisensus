import { type SgNode } from '@ast-grep/napi'
import { dirname, join } from 'node:path'

type ModuleRef = { file: string; name: string }
type SymbolDefinition = ModuleRef & { node: SgNode }
type LocalExport = { path: string; name: string; exported: string }
type ModuleFiles = { imports: Map<string, ModuleRef>; exports: Map<string, ModuleRef>; local: LocalExport[] }
type MediaModulesContext = {
  roots: Map<string, SgNode>
  imports: Map<string, Map<string, ModuleRef>>
  exports: Map<string, Map<string, ModuleRef>>
}

const nodes = (root: SgNode, kind: string) => root.findAll({ rule: { kind } })
const name = (node: SgNode) => node.field('name')?.text() ?? ''
const isFunction = (node: SgNode) =>
  node.kind() === 'function_declaration' ||
  node.kind() === 'arrow_function' ||
  node.kind() === 'function_expression' ||
  node.kind() === 'method_definition'

function relativeTarget(path: string, source: string) {
  if (!source.startsWith('.')) return ''
  const file = join(dirname(path), source)
  return file.startsWith('apps/web/') ? file : ''
}

function declaration(node: SgNode | undefined, symbol: string) {
  if (!node) return undefined
  const fn = nodes(node, 'function_declaration').find(
    (item) => name(item) === symbol && !item.ancestors().some(isFunction),
  )
  if (fn) return fn
  const value = nodes(node, 'variable_declarator')
    .find((item) => name(item) === symbol && !item.ancestors().some(isFunction))
    ?.field('value')
  if (value && (value.kind() === 'arrow_function' || value.kind() === 'function_expression')) return value
  return undefined
}

function params(fn: SgNode) {
  return (
    fn
      .field('parameters')
      ?.children()
      .filter((node) => node.kind() === 'required_parameter' || node.kind() === 'optional_parameter') ?? []
  )
}

function hasIdentifier(text: string, symbol: string) {
  return new RegExp('(?:^|[^\\w$])' + symbol + '(?:$|[^\\w$])', 'u').test(text)
}

function returnTypeFactory(text: string, objectName: string) {
  const match = new RegExp('\\b' + objectName + '\\s*:\\s*ReturnType<typeof\\s+(\\w+)>', 'u').exec(text)
  return match?.[1]
}

function factoryFromType(file: string, fn: SgNode, objectName: string, roots: Map<string, SgNode>) {
  const parameter = params(fn).find((item) => hasIdentifier(item.field('pattern')?.text() ?? '', objectName))
  if (!parameter) return undefined
  const type = parameter.field('type')?.text() ?? parameter.text()
  const inline = returnTypeFactory(type, objectName)
  if (inline) return inline
  for (const alias of nodes(roots.get(file)!, 'type_alias_declaration')) {
    if (!hasIdentifier(type, name(alias))) continue
    const found = returnTypeFactory(alias.field('value')?.text() ?? '', objectName)
    if (found) return found
  }
  return undefined
}

function factoryForObject(file: string, owner: SgNode, object: SgNode, roots: Map<string, SgNode>) {
  if (object.kind() === 'call_expression') return object.field('function')?.text()
  if (object.kind() !== 'identifier') return undefined
  const local = nodes(owner, 'variable_declarator')
    .find((item) => name(item) === object.text())
    ?.field('value')
  if (local?.kind() === 'call_expression') return local.field('function')?.text()
  return factoryFromType(file, owner, object.text(), roots)
}

function ownedReturns(fn: SgNode) {
  return nodes(fn, 'return_statement').filter((item) => {
    let parent = item.parent()
    while (parent && !isFunction(parent)) parent = parent.parent()
    return parent?.id() === fn.id()
  })
}

function memberKey(member: SgNode) {
  if (member.kind() === 'pair') return member.field('key')?.text()
  if (member.kind() === 'method_definition') return member.field('name')?.text()
  return member.kind() === 'shorthand_property_identifier' ? member.text() : undefined
}

function memberInObject(object: SgNode, method: string) {
  for (const member of object.children()) {
    if (memberKey(member) !== method) continue
    return member.kind() === 'pair' ? member.field('value') : member
  }
  return undefined
}

function factoryMember(fn: SgNode, method: string) {
  for (const ret of ownedReturns(fn)) {
    const object = ret.children().find((child) => child.isNamed() && child.kind() === 'object')
    if (!object) continue
    const member = memberInObject(object, method)
    if (member) return member
  }
  return undefined
}

function addImports(statement: SgNode, target: string, imports: Map<string, ModuleRef>) {
  for (const item of nodes(statement, 'import_specifier')) {
    const importedName = name(item)
    if (!importedName) continue
    imports.set(item.field('alias')?.text() ?? importedName, { file: target, name: importedName })
  }
}

function addExports(
  path: string,
  statement: SgNode,
  target: string,
  exports: Map<string, ModuleRef>,
  local: LocalExport[],
) {
  for (const item of nodes(statement, 'export_specifier')) {
    const localName = name(item)
    if (!localName) continue
    const exported = item.field('alias')?.text() ?? localName
    if (target) exports.set(exported, { file: target, name: localName })
    else local.push({ path, name: localName, exported })
  }
}

function readModule(path: string, root: SgNode): ModuleFiles {
  const imports = new Map<string, ModuleRef>()
  const exports = new Map<string, ModuleRef>()
  const local: LocalExport[] = []
  for (const statement of root.children()) {
    const source = statement.field('source')?.text().slice(1, -1) ?? ''
    const target = relativeTarget(path, source)
    if (statement.kind() === 'import_statement' && target) addImports(statement, target, imports)
    if (statement.kind() === 'export_statement') addExports(path, statement, target, exports, local)
  }
  return { imports, exports, local }
}

function moduleContext(roots: Map<string, SgNode>): MediaModulesContext {
  const imports = new Map<string, Map<string, ModuleRef>>()
  const exports = new Map<string, Map<string, ModuleRef>>()
  const local: LocalExport[] = []
  for (const [path, root] of roots) {
    const files = readModule(path, root)
    imports.set(path, files.imports)
    exports.set(path, files.exports)
    local.push(...files.local)
  }
  for (const item of local) {
    const ref = imports.get(item.path)?.get(item.name)
    exports.get(item.path)?.set(item.exported, ref ?? { file: item.path, name: item.name })
  }
  return { roots, imports, exports }
}

function resolveSymbol(
  ctx: MediaModulesContext,
  file: string,
  symbol: string,
  seen = new Set<string>(),
): SymbolDefinition | undefined {
  const key = file + '#' + symbol
  if (seen.has(key)) return undefined
  seen.add(key)
  const ref = ctx.exports.get(file)?.get(symbol)
  if (ref && (ref.file !== file || ref.name !== symbol)) return resolveSymbol(ctx, ref.file, ref.name, seen)
  const node = declaration(ctx.roots.get(file), symbol)
  if (node) return { file, name: symbol, node }
  const imported = ctx.imports.get(file)?.get(symbol)
  return imported ? resolveSymbol(ctx, imported.file, imported.name, seen) : undefined
}

const isFetchCall = (call: SgNode) => /(?:^|\.)fetch$/u.test(call.field('function')?.text() ?? '')

function identifierTarget(call: SgNode) {
  const target = call.field('function')?.text() ?? ''
  return /^\w+$/u.test(target) ? target : undefined
}

function networkReachable(
  ctx: MediaModulesContext,
  file: string,
  symbol: string,
  seen = new Set<string>(),
): boolean {
  const definition = resolveSymbol(ctx, file, symbol)
  if (!definition) return false
  const key = definition.file + '#' + definition.name
  if (seen.has(key)) return false
  seen.add(key)
  const calls = nodes(definition.node, 'call_expression')
  if (calls.some(isFetchCall)) return true
  for (const call of calls) {
    const target = identifierTarget(call)
    if (target && networkReachable(ctx, definition.file, target, seen)) return true
  }
  return false
}

function nodeNetwork(ctx: MediaModulesContext, file: string, node: SgNode, seen: Set<string>) {
  const calls = nodes(node, 'call_expression')
  if (calls.some(isFetchCall)) return true
  for (const call of calls) {
    const target = identifierTarget(call)
    if (target && networkReachable(ctx, file, target, seen)) return true
  }
  return false
}

function factoryMethod(
  ctx: MediaModulesContext,
  file: string,
  factory: string,
  method: string,
  seen = new Set<string>(),
) {
  const definition = resolveSymbol(ctx, file, factory)
  if (!definition) return false
  const key = definition.file + '#' + factory + '.' + method
  if (seen.has(key)) return false
  seen.add(key)
  const member = factoryMember(definition.node, method)
  return !!member && nodeNetwork(ctx, definition.file, member, seen)
}

function memberIssuer(ctx: MediaModulesContext, file: string, owner: SgNode, target: SgNode) {
  const object = target.field('object')
  const method = target.field('property')?.text()
  if (!object || !method) return undefined
  const factory = factoryForObject(file, owner, object, ctx.roots)
  if (!factory || !factoryMethod(ctx, file, factory, method)) return undefined
  return method
}

function directIssuer(ctx: MediaModulesContext, file: string, targetName: string) {
  if (!/^\w+$/u.test(targetName)) return undefined
  const known = ctx.imports.get(file)?.has(targetName) || !!declaration(ctx.roots.get(file), targetName)
  if (!known) return undefined
  if (/(?:ReadUrl|Grant)$/u.test(targetName) || networkReachable(ctx, file, targetName)) return targetName
  return undefined
}

function requestIssuer(ctx: MediaModulesContext, file: string, owner: SgNode, call: SgNode) {
  const target = call.field('function')
  if (target?.kind() === 'member_expression') return memberIssuer(ctx, file, owner, target)
  return directIssuer(ctx, file, target?.text() ?? '')
}

function functionIssuers(
  ctx: MediaModulesContext,
  file: string,
  symbol: string,
  seen = new Set<string>(),
): string[] {
  const definition = resolveSymbol(ctx, file, symbol)
  if (!definition || !isFunction(definition.node)) return []
  const key = definition.file + '#' + definition.name
  if (seen.has(key)) return []
  seen.add(key)
  const result = new Set<string>()
  for (const call of nodes(definition.node, 'call_expression')) {
    const issuer = requestIssuer(ctx, definition.file, definition.node, call)
    if (issuer) {
      result.add(issuer)
      continue
    }
    const target = call.field('function')
    if (target?.kind() !== 'identifier') continue
    for (const nested of functionIssuers(ctx, definition.file, target.text(), seen)) result.add(nested)
  }
  return [...result]
}

export function createMediaModules(roots: Map<string, SgNode>) {
  const ctx = moduleContext(roots)
  return {
    functionNode: (file: string, symbol: string) => declaration(ctx.roots.get(file), symbol),
    functionIssuers: (file: string, symbol: string) => functionIssuers(ctx, file, symbol),
    importTarget: (file: string, symbol: string) => ctx.imports.get(file)?.get(symbol)?.file ?? '',
    networkReachable: (file: string, symbol: string) => networkReachable(ctx, file, symbol),
    requestIssuer: (file: string, owner: SgNode, call: SgNode) => requestIssuer(ctx, file, owner, call),
  }
}
