import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import {
  API,
  SignatureKind,
  SymbolFlags,
  type Checker,
  type Symbol as TsSymbol,
} from 'typescript/unstable/sync'

export const domains = ['ic', 'cy', 'jm', 'shared']
export const base = 'apps/web/lib/business-api/'
type Catalog = Record<string, string[]>
type Signature = { file: string; signature: string }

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

export function readTypes(factoryKeys: Set<string>) {
  const api = new API()
  const catalog: Catalog = {}
  const factories: Catalog = {}
  const types = new Map<string, Signature>()
  try {
    const config = resolve('apps/web/tsconfig.json')
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config)
    assert(project)
    const c: Checker = project.checker
    for (const domain of domains) {
      const file = base + domain + '.ts'
      const source = project.program.getSourceFile(resolve(file))
      assert(source)
      const mod: TsSymbol | undefined = c.getSymbolAtLocation(source)
      assert(mod)
      for (const ns of c.getExportsOfModule(mod)) {
        const key: string = domain + '.' + ns.name
        const names: string[] = []
        catalog[key] = names
        for (const symbol of c.getExportsOfModule(target(c, ns))) {
          const info = describe(c, symbol, file)
          if (!info) continue
          const id: string = key + '.' + symbol.name
          names.push(symbol.name)
          types.set(id, info)
          if (!factoryKeys.has(id)) continue
          assert(info.call, id)
          const result = c.getReturnTypeOfSignature(info.call)
          assert(result, id)
          const members: string[] = []
          factories[id] = members
          for (const property of c.getPropertiesOfType(result)) {
            const member = describe(c, property, info.file)
            if (member) {
              members.push(property.name)
              types.set(id + '.' + property.name, member)
            }
          }
        }
      }
    }
    const proxies = globSync('apps/web/app/{api,admin/bundles/api}/**/route.ts')
      .sort()
      .map((file) => {
        const source = project.program.getSourceFile(resolve(file))
        assert(source, file)
        const mod: TsSymbol | undefined = c.getSymbolAtLocation(source)
        assert(mod, file)
        const methods = c.getExportsOfModule(mod).map((s) => s.name)
        const path = file.slice('apps/web/app'.length, -'/route.ts'.length)
        const prefix = path.split('/[')[0]
        return {
          file,
          methods,
          accepts: (url: string) =>
            path === url ||
            (path.includes('/[') &&
              (url.startsWith(prefix + '/') || (path.includes('/[[') && url === prefix))),
        }
      })
    return { types, catalog, factories, proxies }
  } finally {
    api.close()
  }
}
