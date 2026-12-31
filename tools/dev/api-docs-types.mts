import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import {
  API,
  SignatureKind,
  SymbolFlags,
  type Checker,
  type Project,
  type Symbol as TsSymbol,
} from 'typescript/unstable/sync'

export const domains = ['ic', 'cy', 'jm', 'shared']
export const base = 'apps/web/lib/business-api/'
type Catalog = Record<string, string[]>
type Signature = { file: string; signature: string }
type TypeState = { types: Map<string, Signature>; catalog: Catalog; factories: Catalog }
type TypeContext = {
  project: Project
  checker: Checker
  factoryKeys: ReadonlySet<string>
  state: TypeState
}

function target(c: Checker, s: TsSymbol) {
  return s.flags & SymbolFlags.Alias ? c.getAliasedSymbol(s) : s
}

function describe(c: Checker, s: TsSymbol, file: string) {
  const symbol = target(c, s)
  const type = c.getTypeOfSymbol(symbol)
  if (!type) return
  const call = c.getSignaturesOfType(type, SignatureKind.Call)[0]
  if (!call && !c.getSignaturesOfType(type, SignatureKind.Construct).length) return
  const source = symbol.valueDeclaration?.resolve()?.getSourceFile().fileName
  // TypeFormatFlags.NoTruncation
  const signature = c.typeToString(type, undefined, 1)
  assert(!signature.includes(process.cwd()), signature)
  return { file: source ? relative('.', source) : file, signature, call }
}

function collectFactoryMembers(
  context: TypeContext,
  id: string,
  file: string,
  call: ReturnType<Checker['getSignaturesOfType']>[number],
) {
  const members: string[] = []
  const result = context.checker.getReturnTypeOfSignature(call)
  assert(result, id)
  context.state.factories[id] = members
  for (const property of context.checker.getPropertiesOfType(result)) {
    const member = describe(context.checker, property, file)
    if (!member) continue
    members.push(property.name)
    context.state.types.set(id + '.' + property.name, member)
  }
}

function collectNamespace(context: TypeContext, domain: string, namespace: TsSymbol, file: string) {
  const key: string = domain + '.' + namespace.name
  const names: string[] = []
  context.state.catalog[key] = names
  for (const symbol of context.checker.getExportsOfModule(target(context.checker, namespace))) {
    const info = describe(context.checker, symbol, file)
    if (!info) continue
    const id: string = key + '.' + symbol.name
    names.push(symbol.name)
    context.state.types.set(id, info)
    if (!context.factoryKeys.has(id)) continue
    assert(info.call, id)
    collectFactoryMembers(context, id, info.file, info.call)
  }
}

function collectDomain(context: TypeContext, domain: string) {
  const file = base + domain + '.ts'
  const source = context.project.program.getSourceFile(resolve(file))
  assert(source)
  const mod: TsSymbol | undefined = context.checker.getSymbolAtLocation(source)
  assert(mod)
  for (const namespace of context.checker.getExportsOfModule(mod))
    collectNamespace(context, domain, namespace, file)
}

function readProxy(context: TypeContext, file: string) {
  const source = context.project.program.getSourceFile(resolve(file))
  assert(source, file)
  const mod: TsSymbol | undefined = context.checker.getSymbolAtLocation(source)
  assert(mod, file)
  const methods = context.checker.getExportsOfModule(mod).map((symbol) => symbol.name)
  const path = file.slice('apps/web/app'.length, -'/route.ts'.length)
  const prefix = path.split('/[')[0]
  return {
    file,
    methods,
    accepts: (url: string) =>
      path === url ||
      (path.includes('/[') && (url.startsWith(prefix + '/') || (path.includes('/[[') && url === prefix))),
  }
}

function readProxies(context: TypeContext) {
  return globSync('apps/web/app/{api,admin/bundles/api}/**/route.ts')
    .sort()
    .map((file) => readProxy(context, file))
}

export function readTypes(factoryKeys: Set<string>) {
  const api = new API()
  const state: TypeState = {
    types: new Map<string, Signature>(),
    catalog: {},
    factories: {},
  }
  try {
    const config = resolve('apps/web/tsconfig.json')
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config)
    assert(project)
    const context: TypeContext = {
      project,
      checker: project.checker,
      factoryKeys,
      state,
    }
    for (const domain of domains) collectDomain(context, domain)
    return { ...state, proxies: readProxies(context) }
  } finally {
    api.close()
  }
}
