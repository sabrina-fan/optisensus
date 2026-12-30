import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { callee, importTarget, nodeName, nodes, owner, variableValue } from './business-api-media-ast.mts'
import { createMediaModules } from './business-api-media-modules.mts'
import type { CallSite, MediaScan, Site } from './business-api-media-types.mts'

type SiteState = { props: Map<string, Site[]>; sinks: Site[] }

const mediaTag = /^(?:audio|video|img|source|iframe)$/u

function sourceRoot(source: string | SgNode) {
  return typeof source === 'string' ? parse(Lang.Tsx, source).root() : source
}

function readImports(path: string, root: SgNode) {
  const imports = new Map<string, string>()
  for (const item of nodes(root, 'import_specifier')) {
    const file = importTarget(path, item)
    const typeOnly = item
      .ancestors()
      .some((node) => node.kind() === 'import_statement' && node.text().startsWith('import type '))
    if (file && !item.text().startsWith('type ') && !typeOnly)
      imports.set(item.field('alias')?.text() ?? nodeName(item), file)
  }
  return imports
}

function jsxExpressionValue(node: SgNode) {
  return node
    .children()
    .find((child) => child.kind() === 'jsx_expression')
    ?.text()
    .slice(1, -1)
    .trim()
}

function isSinkAttribute(attr: string | undefined, tag: string) {
  return (attr === 'src' && mediaTag.test(tag)) || (attr === 'href' && tag === 'a')
}

function addPropsSite(state: SiteState, path: string, node: SgNode, imports: Map<string, string>) {
  const tag = node.parent()?.field('name')?.text() ?? ''
  const attr = node.children()[0]?.text()
  const value = jsxExpressionValue(node)
  if (!value) return
  if (isSinkAttribute(attr, tag)) {
    state.sinks.push({ path, node, value, tag })
    return
  }
  if (!/^[A-Z]/u.test(tag)) return
  const key = [imports.get(tag) ?? path, tag, attr].join(':')
  const list = state.props.get(key) ?? []
  list.push({ path, node, value })
  state.props.set(key, list)
}

function scanAttributes(path: string, root: SgNode, imports: Map<string, string>, state: SiteState) {
  if (!path.endsWith('x')) return
  for (const node of nodes(root, 'jsx_attribute')) addPropsSite(state, path, node, imports)
}

function spreadSource(spread: SgNode) {
  return spread
    .text()
    .replace(/^\.\.\./u, '')
    .trim()
}

function spreadObjectSrc(element: SgNode, source: string) {
  const fn = owner(element)
  const object = variableValue(fn, source)
  return (
    object &&
    nodes(object, 'pair')
      .find((node) => node.field('key')?.text() === 'src')
      ?.field('value')
  )
}

function spreadValue(element: SgNode, spread: SgNode) {
  const source = spreadSource(spread)
  if (!/^\w+$/u.test(source)) return undefined
  const value = spreadObjectSrc(element, source)?.text()
  return value && /^\w+$/u.test(value) ? value : undefined
}

function scanSpreads(path: string, root: SgNode, state: SiteState) {
  if (!path.endsWith('x')) return
  for (const element of [...nodes(root, 'jsx_self_closing_element'), ...nodes(root, 'jsx_opening_element')]) {
    const tag = element.field('name')?.text() ?? ''
    if (!mediaTag.test(tag)) continue
    for (const spread of nodes(element, 'spread_element')) {
      const value = spreadValue(element, spread)
      if (value) state.sinks.push({ path, node: element, value, tag })
    }
  }
}

function scanAssignments(path: string, root: SgNode, state: SiteState) {
  for (const node of nodes(root, 'assignment_expression')) {
    if (/^\w+\.(?:src|href)$/u.test(node.field('left')?.text() ?? ''))
      state.sinks.push({ path, node, value: node.field('right')!.text() })
  }
}

function addCallSite(index: Map<string, CallSite[]>, path: string, call: SgNode, key: string) {
  const list = index.get(key) ?? []
  list.push({ path, call })
  index.set(key, list)
}

function addCallKind(index: Map<string, CallSite[]>, path: string, root: SgNode, kind: string) {
  for (const call of nodes(root, kind)) {
    const key = kind === 'call_expression' ? callee(call) : (call.field('name')?.text() ?? '')
    addCallSite(index, path, call, key)
  }
}

export function indexCallSites(roots: Map<string, SgNode>) {
  const index = new Map<string, CallSite[]>()
  for (const [path, root] of roots) {
    addCallKind(index, path, root, 'call_expression')
    if (!path.endsWith('x')) continue
    addCallKind(index, path, root, 'jsx_self_closing_element')
    addCallKind(index, path, root, 'jsx_opening_element')
  }
  return index
}

export function scanMedia(files: Map<string, string | SgNode>): MediaScan {
  const roots = new Map<string, SgNode>()
  const links = new Map<string, Map<string, string>>()
  const state: SiteState = { props: new Map(), sinks: [] }
  for (const [path, source] of files) {
    const root = sourceRoot(source)
    roots.set(path, root)
    const imports = readImports(path, root)
    links.set(path, imports)
    scanAttributes(path, root, imports, state)
    scanSpreads(path, root, state)
    scanAssignments(path, root, state)
  }
  return {
    files,
    roots,
    links,
    props: state.props,
    sinks: state.sinks,
    callSites: indexCallSites(roots),
    modules: createMediaModules(roots),
  }
}
