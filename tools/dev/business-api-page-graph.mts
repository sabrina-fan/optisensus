import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { existsSync, globSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Operation } from './business-api-coverage.mts'
import { nativeReads, type Media } from './business-api-media.mts'
import { nodes, read, bindings, liveCalls, shadows } from './business-api-test-assertions.mts'

function imports(root: SgNode, path: string) {
  const result = new Map<string, string>()
  for (const statement of [...nodes(root, 'import_statement'), ...nodes(root, 'export_statement')]) {
    const spec = statement.field('source')?.text().slice(1, -1)
    if (!spec?.startsWith('.') || /^(?:import|export) type /u.test(statement.text())) continue
    const target = join(dirname(path), spec)
    if (!target.startsWith('apps/web/') || !existsSync(target)) continue
    for (const name of nodes(statement, 'identifier')) result.set(name.text(), target)
    result.set(spec, target)
  }
  return result
}

function hostCall(dep: { name: string; spec: string } | undefined, body: SgNode, name: string) {
  return dep?.spec === './host.js' && dep.name === 'bindBusinessHost' && !shadows(body, name)
}

function reachesHost(root: SgNode) {
  const imported = bindings(root)
  const reachable = new Set([root])
  for (const body of reachable) {
    for (const call of liveCalls(body)) {
      const name = call.field('function')?.text() ?? ''
      const dep = imported.get(name)
      if (hostCall(dep, body, name)) return true
      const helper = root
        .children()
        .find((node) => node.kind() === 'function_declaration' && node.field('name')?.text() === name)
      if (helper && ![...reachable].some((node) => node.id() === helper.id())) reachable.add(helper)
    }
  }
  return false
}

export function hostEntry(html: string) {
  for (const script of nodes(parse(Lang.Html, html).root(), 'script_element')) {
    const attrs = nodes(script, 'attribute')
    if (
      !attrs.some((n) => /^type\s*=\s*['"]module['"]$/u.test(n.text())) ||
      attrs.some((n) => n.text().startsWith('src='))
    )
      continue
    const root = parse(Lang.TypeScript, nodes(script, 'raw_text')[0]?.text() ?? '').root()
    if (reachesHost(root)) return true
  }
  return false
}

// 同一读取点只计一次。多处消费同一授权时，可用 mediaLine 精确指明对应行。
export function matchMedia(media: Media[], rows: Operation[], direct: ReadonlySet<string> = new Set()) {
  const remaining = new Set(media)
  const usedSources = new Set<string>()
  const matched = new Map<Operation, Media>()
  const errors: string[] = []
  const sourceKey = (item: Media) =>
    [item.path, item.line, item.issuer ?? '', item.field ?? '', item.endpoint ?? ''].join('|')
  const issuerMatches = (client: string, item: Media) =>
    item.issuer === client.split('.').at(-1) || item.issuer?.split('.').at(-1) === client.split('.').at(-1)
  const reads = rows.filter(
    (row) =>
      row.kind === 'api' &&
      row.method === 'GET' &&
      row.path === '{grantUrl}' &&
      row.test &&
      row.client &&
      !direct.has(row.client),
  )
  for (const row of reads.sort((a, b) => Number(!!b.mediaLine) - Number(!!a.mediaLine))) {
    const located = media.filter(
      (item) => item.path === row.entry && (row.mediaLine === undefined || row.mediaLine === item.line),
    )
    const item = located.find(
      (candidate) =>
        remaining.has(candidate) &&
        !usedSources.has(sourceKey(candidate)) &&
        (!candidate.issuer || issuerMatches(row.client, candidate)),
    )
    if (item) {
      matched.set(row, item)
      remaining.delete(item)
      usedSources.add(sourceKey(item))
    } else if (row.mediaLine !== undefined || media.some((m) => m.path === row.entry))
      errors.push('无对应媒体读取 ' + row.entry + ' ' + row.operation)
  }
  for (const item of remaining)
    errors.push('未登记浏览器媒体 ' + item.path + ':' + item.line + ' ' + item.expression)
  return { matched, errors }
}

function dynamicImports(root: SgNode, path: string, links: Map<string, string>) {
  for (const call of nodes(root, 'call_expression')) {
    if (call.field('function')?.text() !== 'import') continue
    const spec = call
      .field('arguments')
      ?.find({ rule: { kind: 'string' } })
      ?.text()
      .slice(1, -1)
    if (!spec?.startsWith('.')) continue
    const target = join(dirname(path), spec)
    if (target.startsWith('apps/web/') && existsSync(target)) links.set(spec, target)
  }
}

function pageLinks(
  edges: Map<string, Map<string, string>>,
  references: Map<string, Set<string>>,
  pages: string[],
) {
  const roots = new Map<string, Set<string>>()
  function mark(file: string, page: string) {
    const owners = roots.get(file) ?? new Set<string>()
    if (owners.has(page)) return
    owners.add(page)
    roots.set(file, owners)
    for (const link of new Set(edges.get(file)?.values())) mark(link, page)
  }
  for (const page of pages) mark(page, page)
  function samePage(left: string, right: string) {
    return [...(roots.get(left) ?? [])].some((page) => roots.get(right)?.has(page))
  }
  function reaches(entry: string, name: string, seen = new Set<string>()): boolean {
    if (seen.has(entry)) return false
    seen.add(entry)
    if (references.get(entry)?.has(name)) return true
    return [...new Set(edges.get(entry)?.values())].some((file) => reaches(file, name, seen))
  }
  return { samePage, reaches }
}

export function pageGraph() {
  const edges = new Map<string, Map<string, string>>()
  const localFunctions = new Map<string, Set<string>>()
  const references = new Map<string, Set<string>>()
  const media: Media[] = []
  const parsed = new Map<string, SgNode>()
  function visit(path: string) {
    if (edges.has(path)) return
    const root = parse(path.endsWith('x') ? Lang.Tsx : Lang.TypeScript, read(path)).root()
    parsed.set(path, root)
    const links = imports(root, path)
    localFunctions.set(
      path,
      new Set(
        root
          .children()
          .filter((n) => n.kind() === 'function_declaration')
          .map((n) => n.field('name')?.text() ?? ''),
      ),
    )
    dynamicImports(root, path, links)
    edges.set(path, links)
    references.set(
      path,
      new Set(
        root
          .findAll({
            rule: {
              any: ['identifier', 'property_identifier', 'shorthand_property_identifier'].map((kind) => ({
                kind,
              })),
              not: { inside: { kind: 'import_statement', stopBy: 'end' } },
            },
          })
          .map((n) => n.text()),
      ),
    )
    for (const file of new Set(links.values())) if (/\.[cm]?[jt]sx?$/u.test(file)) visit(file)
  }
  const pages = globSync('apps/web/app/**/{page,layout,route}.{ts,tsx,js,jsx}')
  const example = 'apps/web/lib/business-api/example.html'
  if (existsSync(example) && hostEntry(read(example))) pages.push(join(dirname(example), 'host.ts'))
  for (const page of pages) visit(page)
  media.push(...nativeReads(new Map(parsed)))
  return { edges, media, localFunctions, ...pageLinks(edges, references, pages) }
}
