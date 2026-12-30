import type { SgNode } from '@ast-grep/napi'
import { nodeName, nodes, owner, variableValue } from './business-api-media-ast.mts'
import { callName, callTargetFile } from './business-api-media-issuers.mts'
import { hookIssuer } from './business-api-media-state.mts'
import type { Binding, MediaScan, Site } from './business-api-media-types.mts'

export type HookRequest = {
  path: string
  fn: SgNode
  objectName: string
  property: string
  depth: number
}

function spreadSource(spread: SgNode) {
  return spread
    .text()
    .replace(/^\.\.\./u, '')
    .trim()
}

function targetParameters(scan: MediaScan, path: string, fnName: string) {
  const targetFile = scan.modules.functionNode(path, fnName) ? path : scan.links.get(path)?.get(fnName)
  const target = targetFile ? scan.modules.functionNode(targetFile, fnName) : undefined
  return (
    target
      ?.field('parameters')
      ?.children()
      .filter((node) => node.isNamed())
      .map((node) => node.field('pattern')?.text() ?? node.text().split(':')[0]!.trim()) ?? []
  )
}

function callArgument(scan: MediaScan, path: string, fnName: string, param: string, call: SgNode) {
  const fn = owner(call)
  const params = targetParameters(scan, path, fnName)
  const index = params.findIndex((item) => item === param || item.includes('{ ' + param))
  const arg = call
    .field('arguments')
    ?.children()
    .filter((node) => node.isNamed())[index]
  return fn && arg ? { path, node: call, value: arg.text() } : undefined
}

function attributeValue(call: SgNode, param: string) {
  const attr = nodes(call, 'jsx_attribute').find((item) => item.children()[0]?.text() === param)
  return attr
    ?.children()
    .find((node) => node.kind() === 'jsx_expression')
    ?.text()
    .slice(1, -1)
    .trim()
}

function jsxSpreads(call: SgNode) {
  return call
    .children()
    .filter((child) => child.kind() === 'jsx_expression')
    .flatMap((child) => nodes(child, 'spread_element'))
}

function spreadValue(spreads: SgNode[], param: string) {
  return spreads
    .flatMap((spread) => nodes(spread, 'pair'))
    .find((item) => item.field('key')?.text() === param)
    ?.field('value')
    ?.text()
}

function forwardSites(
  scan: MediaScan,
  request: { fnName: string; param: string; seen: Set<string> },
  call: SgNode,
  spreads: SgNode[],
) {
  const containing = owner(call)
  const outer = nodeName(containing ?? call)
  const parameters = containing?.field('parameters')?.text() ?? ''
  const result: Site[] = []
  for (const spread of spreads) {
    const forwarded = spreadSource(spread)
    if (!/^\w+$/u.test(forwarded)) continue
    if (!new RegExp('\\b' + forwarded + '\\b', 'u').test(parameters)) continue
    if (!outer || outer === request.fnName) continue
    result.push(...callArgSites(scan, outer, request.param, request.seen))
  }
  return result
}

function jsxArgSites(
  scan: MediaScan,
  site: { path: string; fnName: string; param: string; seen: Set<string> },
  call: SgNode,
): Site[] {
  const spreads = jsxSpreads(call)
  const value = attributeValue(call, site.param) ?? spreadValue(spreads, site.param)
  if (value) return [{ path: site.path, node: call, value }]
  return forwardSites(scan, { fnName: site.fnName, param: site.param, seen: site.seen }, call, spreads)
}

export function callArgSites(
  scan: MediaScan,
  fnName: string,
  param: string,
  seen = new Set<string>(),
): Site[] {
  const key = fnName + ':' + param
  if (seen.has(key)) return []
  seen.add(key)
  const result: Site[] = []
  for (const { path, call } of scan.callSites.get(fnName) ?? []) {
    if (call.kind() === 'call_expression') {
      const site = callArgument(scan, path, fnName, param, call)
      if (site) result.push(site)
    } else {
      result.push(...jsxArgSites(scan, { path, fnName, param, seen }, call))
    }
  }
  return result
}

export function hookForObject(scan: MediaScan, request: HookRequest): Binding | undefined {
  if (request.depth > 6) return undefined
  const found = objectHookBinding(scan, request)
  if (found) return found
  if (!request.fn.field('parameters')?.text().includes(request.objectName)) return undefined
  return forwardedHook(scan, request, nodeName(request.fn))
}

function objectHookBinding(scan: MediaScan, request: HookRequest) {
  const hook = callName(variableValue(request.fn, request.objectName))
  if (!hook) return undefined
  const file = callTargetFile(scan, request.path, hook)
  return file ? hookIssuer(scan, file, hook, request.property) : undefined
}

function forwardedHook(scan: MediaScan, request: HookRequest, fnName: string) {
  for (const site of callArgSites(scan, fnName, request.objectName)) {
    const caller = owner(site.node)
    if (!caller || !/^\w+$/u.test(site.value)) continue
    const found = hookForObject(scan, {
      path: site.path,
      fn: caller,
      objectName: site.value,
      property: request.property,
      depth: request.depth + 1,
    })
    if (found) return found
  }
  return undefined
}
