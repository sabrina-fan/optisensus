import type { SgNode } from '@ast-grep/napi'
import {
  callee,
  firstArgument,
  linkHas,
  nodeName,
  nodes,
  owner,
  variableValue,
} from './business-api-media-ast.mts'
import { callArgSites, hookForObject } from './business-api-media-calls.mts'
import { directBinding, grantUrlBinding, NO_MATCH, stop, type Step } from './business-api-media-direct.mts'
import { callIssuer, callTargetFile, dedupeBindings } from './business-api-media-issuers.mts'
import { stateBindings } from './business-api-media-state.mts'
import { callArgumentBinding, propertyBinding } from './business-api-media-tail.mts'
import type { Binding, MediaScan, Site } from './business-api-media-types.mts'

type ResolveRequest = { path: string; fn: SgNode; value: string }
type UrlFieldRequest = { path: string; fn: SgNode; objectName: string; depth: number }
const playbackUrlField = /(?:[pP]layback)Url$/u

function isUrlObjectField(fn: SgNode, objectName: string, field: string) {
  if (!/^(?:preview|playback)Url$/u.test(field)) return false
  if (!nodes(fn, 'identifier').some((item) => item.text() === objectName)) return false
  return !fn.text().includes('URL.createObjectURL')
}

function initBaseBinding(scan: MediaScan, path: string, fn: SgNode, init: SgNode, depth: number) {
  if (init.kind() !== 'subscript_expression' && init.kind() !== 'member_expression') return undefined
  const base = nodes(init, 'identifier')[0]?.text()
  if (!base) return undefined
  const found = resolveName(scan, path, fn, base, depth + 1)
  return found?.issuer ? found : undefined
}

function previewPropBinding(scan: MediaScan, path: string, fn: SgNode, objectName: string) {
  if (objectName !== 'preview' || fn.text().includes('URL.createObjectURL')) return undefined
  const supplied = scan.props.get([path, nodeName(fn), objectName].join(':')) ?? []
  return supplied.length && supplied.every((prop) => /^\w+\.\w+$/u.test(prop.value)) ? {} : undefined
}

function fileReadIssue(scan: MediaScan, file: string, body: SgNode, matchLast: boolean) {
  return nodes(body, 'call_expression').find((item) => {
    const name = callee(item)
    if (!name.endsWith('ReadUrl')) return false
    const links = scan.links.get(file)
    return matchLast ? linkHas(links!, name) : !!links?.has(name)
  })
}

function hookImageBinding(scan: MediaScan, file: string, hook: string) {
  const root = scan.files.get(file)
  if (!root || typeof root === 'string') return undefined
  const body = nodes(root, 'function_declaration').find((item) => nodeName(item) === hook)
  if (!body) return undefined
  const issue = fileReadIssue(scan, file, body, false)
  if (issue && /url:\s*image\.url/u.test(body.text())) return { issuer: callee(issue) }
  return undefined
}

function initHookFile(scan: MediaScan, path: string, init: SgNode | null | undefined) {
  if (!init) return undefined
  const hook = callee(init)
  if (!hook) return undefined
  const file = scan.links.get(path)?.get(hook)
  return file ? { file, hook } : undefined
}

function parameterNameBinding(scan: MediaScan, path: string, fn: SgNode, objectName: string, depth: number) {
  if (!fn.field('parameters')?.text().includes(objectName)) return undefined
  return resolveName(scan, path, fn, objectName, depth + 1)
}

function urlFieldBinding(scan: MediaScan, request: UrlFieldRequest) {
  const init = variableValue(request.fn, request.objectName)
  const based = init && initBaseBinding(scan, request.path, request.fn, init, request.depth)
  if (based) return based
  const parameter = parameterNameBinding(scan, request.path, request.fn, request.objectName, request.depth)
  if (parameter) return parameter
  const supplied = previewPropBinding(scan, request.path, request.fn, request.objectName)
  if (supplied) return supplied
  const hook = initHookFile(scan, request.path, init)
  return hook ? hookImageBinding(scan, hook.file, hook.hook) : undefined
}

function memberFieldBinding(scan: MediaScan, request: ResolveRequest, depth: number): Step {
  const member = /^(\w+)\.(\w+)(?:\s*(?:\?\?|\|\|)\s*undefined)?$/u.exec(request.value)
  if (!member) return NO_MATCH
  const objectName = member[1]
  const field = member[2]
  if (!objectName || !field) return stop()
  if (field === 'previews') {
    const found = hookForObject(scan, {
      path: request.path,
      fn: request.fn,
      objectName,
      property: field,
      depth,
    })
    if (found) return stop(found)
  }
  if (isUrlObjectField(request.fn, objectName, field)) return stop({ field })
  if (field === 'url') {
    const found = urlFieldBinding(scan, { ...request, objectName, depth })
    if (found) return stop(found)
  }
  return stop()
}

function localBinary(fn: SgNode, value: string) {
  if (!/^\w+$/u.test(value)) return undefined
  const local = variableValue(fn, value)
  if (local?.kind() !== 'binary_expression') return undefined
  if (!local.text().includes('??') && !local.text().includes('||')) return undefined
  return local
}

function panelCall(scan: MediaScan, path: string, fn: SgNode, local: SgNode) {
  const panel = owner(fn)
  if (!panel) return undefined
  const call = variableValue(panel, local.text())?.field('function')
  if (!call) return undefined
  const file = scan.links.get(path)?.get(callee(call))
  return file ? { file, call } : undefined
}

function panelCallBody(scan: MediaScan, path: string, fn: SgNode, local: SgNode) {
  const found = panelCall(scan, path, fn, local)
  if (!found) return undefined
  const root = scan.files.get(found.file)
  if (!root || typeof root === 'string') return undefined
  const body = nodes(root, 'function_declaration').find((item) => nodeName(item) === callee(found.call))
  return body ? { file: found.file, body } : undefined
}

function panelReadBinding(scan: MediaScan, path: string, fn: SgNode, local: SgNode): Binding | undefined {
  const target = panelCallBody(scan, path, fn, local)
  if (!target) return undefined
  const issue = fileReadIssue(scan, target.file, target.body, true)
  if (!issue || !/\.previewUrl\b/u.test(target.body.text())) return undefined
  const reads = (target.body.text().match(/ReadUrl\s*\(/gu) ?? []).length
  if (reads < 1 && !/grant\.url/u.test(target.body.text())) return undefined
  return { issuer: callee(issue) }
}

function identifierLocalBinding(
  scan: MediaScan,
  site: Site,
  fn: SgNode,
  local: SgNode,
  depth: number,
): Binding | undefined {
  if (nodes(fn, 'identifier').some((item) => item.text() === local.text()))
    return resolve(scan, { path: site.path, node: site.node, value: local.text() }, depth + 1)
  return panelReadBinding(scan, site.path, fn, local)
}

function callLocalBinding(scan: MediaScan, request: ResolveRequest, local: SgNode) {
  const hook = callee(local)
  const file =
    scan.links.get(request.path)?.get(hook) ??
    (scan.modules.functionNode(request.path, hook) ? request.path : '')
  const issuer = file && callIssuer(scan.modules, file, hook)
  if (issuer) return { issuer }
  if (!request.fn.field('parameters')?.text().includes(hook)) return undefined
  return suppliedHookBinding(scan, request.path, request.fn, hook)
}

function supplyHookBody(scan: MediaScan, supply: Site) {
  const panel = owner(supply.node)
  if (!panel) return undefined
  const suppliedHook = variableValue(panel, supply.value)?.field('function')?.text()
  if (!suppliedHook) return undefined
  const file = scan.links.get(supply.path)?.get(suppliedHook)
  if (!file) return undefined
  const root = scan.files.get(file)
  if (!root || typeof root === 'string') return undefined
  const body = nodes(root, 'function_declaration').find((item) => nodeName(item) === suppliedHook)
  return body ? { file, body } : undefined
}

function supplyHookIssuer(scan: MediaScan, supply: Site, hook: string) {
  const target = supplyHookBody(scan, supply)
  if (!target) return undefined
  const issue = fileReadIssue(scan, target.file, target.body, false)
  if (!issue) return undefined
  const forwards = nodes(target.body, 'pair').some(
    (item) => item.field('key')?.text() === hook && item.field('value')?.kind() === 'arrow_function',
  )
  return forwards ? callee(issue) : undefined
}

function suppliedHookBinding(scan: MediaScan, path: string, fn: SgNode, hook: string) {
  for (const prop of scan.props.get([path, nodeName(fn), hook].join(':')) ?? []) {
    const parent = owner(prop.node)
    if (!parent || !prop.value.endsWith('.' + hook)) continue
    const arg = prop.value.split('.')[0] ?? ''
    for (const supply of scan.props.get([prop.path, nodeName(parent), arg].join(':')) ?? []) {
      const issuer = supplyHookIssuer(scan, supply, hook)
      if (issuer) return { issuer }
    }
  }
  return undefined
}

function localBinding(scan: MediaScan, site: Site, request: ResolveRequest, depth: number): Step {
  const local = variableValue(request.fn, request.value)
  if (!local) return NO_MATCH
  if (local.kind() === 'binary_expression' && local.text().includes('??')) {
    return stop(
      resolve(scan, { path: site.path, node: site.node, value: local.field('right')!.text() }, depth + 1),
    )
  }
  if (local.kind() === 'identifier') {
    return stop(identifierLocalBinding(scan, site, request.fn, local, depth))
  }
  if (local.kind() === 'call_expression') return stop(callLocalBinding(scan, request, local))
  return stop()
}

type LocalNameRequest = { path: string; fn: SgNode; variable: string; depth: number }

function memberBase(local: SgNode) {
  if (local.kind() !== 'subscript_expression' && local.kind() !== 'member_expression') return undefined
  return nodes(local, 'identifier')[0]?.text()
}

function localNameBinding(scan: MediaScan, request: LocalNameRequest): Step {
  const local = variableValue(request.fn, request.variable)
  if (!local) return NO_MATCH
  if (local.kind() === 'identifier')
    return stop(resolveName(scan, request.path, request.fn, local.text(), request.depth + 1))
  const base = memberBase(local)
  if (base) return stop(resolveName(scan, request.path, request.fn, base, request.depth + 1))
  if (local.kind() !== 'call_expression') return NO_MATCH
  const hook = callee(local)
  const file = callTargetFile(scan, request.path, hook)
  if (!file) return NO_MATCH
  const issuer = callIssuer(scan.modules, file, hook)
  return issuer ? stop({ issuer }) : NO_MATCH
}

function resolveName(
  scan: MediaScan,
  path: string,
  fn: SgNode,
  variable: string,
  depth: number,
): Binding | undefined {
  if (depth > 6) return undefined
  const local = localNameBinding(scan, { path, fn, variable, depth })
  if (local.matched) return local.binding
  for (const prop of scan.props.get([path, nodeName(fn), variable].join(':')) ?? []) {
    const found = resolve(scan, prop, depth + 1)
    if (found) return found
  }
  for (const site of callArgSites(scan, nodeName(fn), variable)) {
    const caller = owner(site.node)
    if (!caller || !/^\w+$/u.test(site.value)) continue
    const found = resolveName(scan, site.path, caller, site.value, depth + 1)
    if (found) return found
  }
  return undefined
}

function arrowMap(ancestor: SgNode) {
  const binding = ancestor.parent()
  if (!binding || binding.kind() !== 'arguments') return undefined
  const call = binding.parent()
  if (!call) return undefined
  const map = call.field('function')
  if (!map || map.kind() !== 'member_expression') return undefined
  if (map.field('property')?.text() !== 'map') return undefined
  return map
}

function mapFrameInput(ancestor: SgNode, value: string) {
  if (ancestor.kind() !== 'arrow_function') return undefined
  const parameters = ancestor.field('parameters')
  if (!parameters || !parameters.text().includes(value)) return undefined
  const map = arrowMap(ancestor)
  if (!map) return undefined
  return map.field('object')?.text() ?? ''
}

function mappedFrameBinding(scan: MediaScan, path: string, fn: SgNode, node: SgNode, value: string) {
  for (const ancestor of node.ancestors()) {
    const input = mapFrameInput(ancestor, value)
    if (!input) continue
    const mapped = stateBindings(scan, path, fn, input.split('.').at(-1)!)[0]
    if (mapped?.endpoint) return mapped
  }
  return undefined
}

function thenRequest(call: SgNode, fn: SgNode, imports: Map<string, string>) {
  const request = call.field('function')?.field('object')
  if (!request || !callee(call).endsWith('.then')) return undefined
  if (firstArgument(call)?.text() !== nodeName(fn)) return undefined
  const name = callee(request)
  return imports.has(name) && name.endsWith('ReadUrl') ? request : undefined
}

function thenParameterBinding(scan: MediaScan, path: string, fn: SgNode) {
  const outer = owner(fn)
  if (!outer) return undefined
  const imports = scan.links.get(path)!
  for (const call of nodes(outer, 'call_expression')) {
    const request = thenRequest(call, fn, imports)
    if (request) return { issuer: callee(request) }
  }
  return undefined
}

function leadingBinding(scan: MediaScan, site: Site, depth: number): Step {
  if (depth > 6) return stop()
  const direct = directBinding(scan, site, depth, resolve)
  if (direct.matched) return direct
  const fn = owner(site.node)
  if (!fn) return stop()
  const request: ResolveRequest = { path: site.path, fn, value: site.value }
  const grant = grantUrlBinding(scan, site.path, fn, site.value)
  if (grant) return stop(grant)
  return memberFieldBinding(scan, request, depth)
}

function remainingBinding(scan: MediaScan, site: Site, fn: SgNode, depth: number): Step {
  if (!/^\w+$/u.test(site.value)) return stop()
  const request: ResolveRequest = { path: site.path, fn, value: site.value }
  const local = localBinding(scan, site, request, depth)
  if (local.matched) return local
  const state = stateBindings(scan, site.path, fn, site.value)[0]
  if (state) return stop(state)
  const mapped = mappedFrameBinding(scan, site.path, fn, site.node, site.value)
  if (mapped) return stop(mapped)
  if (!fn.field('parameters')?.text().includes(site.value)) return stop()
  const then = thenParameterBinding(scan, site.path, fn)
  if (then) return stop(then)
  const tail = { path: site.path, fn, value: site.value, depth }
  const property = propertyBinding(scan, tail, resolve)
  if (property) return stop(property)
  return stop(callArgumentBinding(scan, tail, resolve))
}

export function resolve(scan: MediaScan, site: Site, depth = 0): Binding | undefined {
  const leading = leadingBinding(scan, site, depth)
  if (leading.matched) return leading.binding
  const fn = owner(site.node)
  if (!fn) return undefined
  return remainingBinding(scan, site, fn, depth).binding
}

function binaryBindings(scan: MediaScan, site: Site, local: SgNode, depth: number): Binding[] | undefined {
  const left = local.field('left')
  const right = local.field('right')
  if (!left || !right) return undefined
  const primary = resolveBindings(scan, { ...site, value: left.text() }, depth + 1)
  const fallback = resolveBindings(scan, { ...site, value: right.text() }, depth + 1)
  if (site.tag === 'img' && fallback.length) return fallback
  if (
    (site.tag === 'video' || site.tag === 'audio') &&
    primary.some((binding) => playbackUrlField.test(binding.field ?? ''))
  )
    return primary
  return dedupeBindings([...primary, ...fallback])
}

export function resolveBindings(scan: MediaScan, site: Site, depth = 0): Binding[] {
  if (depth > 6) return []
  const fn = owner(site.node)
  if (fn && /^\w+$/u.test(site.value)) {
    const state = stateBindings(scan, site.path, fn, site.value)
    if (state.length) return state
    const binary = localBinary(fn, site.value)
    if (binary) {
      const bindings = binaryBindings(scan, site, binary, depth)
      if (bindings) return bindings
    }
  }
  const binding = resolve(scan, site, depth)
  return binding ? [binding] : []
}
