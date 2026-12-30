import type { SgNode } from '@ast-grep/napi'
import {
  callee,
  firstArgument,
  linkHas,
  nodeName,
  nodes,
  unwrap,
  variableValue,
} from './business-api-media-ast.mts'
import { callIssuer, callName, dedupeBindings, wrapperBindings } from './business-api-media-issuers.mts'
import type { Binding, MediaScan } from './business-api-media-types.mts'

function useStateVariable(fn: SgNode, variable: string) {
  const state = nodes(fn, 'variable_declarator').find(
    (item) =>
      item.field('name')?.kind() === 'array_pattern' &&
      nodes(item.field('name')!, 'identifier')[0]?.text() === variable &&
      nodes(item, 'identifier').some((id) => id.text() === 'useState'),
  )
  if (!state) return undefined
  const setter = nodes(state.field('name')!, 'identifier')[1]?.text()
  return setter ? { state, setter } : undefined
}

function directSetterBinding(
  scan: MediaScan,
  path: string,
  fn: SgNode,
  call: SgNode,
  setter: string,
): Binding[] {
  if (callee(call) !== setter) return []
  const request = unwrap(firstArgument(call))
  if (request?.kind() !== 'call_expression') return []
  const issuer = scan.modules.requestIssuer(path, fn, request)
  return issuer ? [{ issuer }] : []
}

function callbackParameter(callback: SgNode) {
  return callback.field('parameter')?.text() ?? callback.field('parameters')?.text().slice(1, -1)
}

function writeInput(write: SgNode, setter: string) {
  const value = firstArgument(write)?.text()
  if (callee(write) === setter) return value
  return firstArgument(write)
    ?.field('function')
    ?.field('arguments')
    ?.children()
    .find((item) => item.isNamed())
    ?.text()
}

function setterWrite(input: string, parameter: string, issuer: string) {
  return (
    (input === parameter && issuer.endsWith('ReadUrl')) ||
    (input === parameter + '.url' && issuer.endsWith('Grant'))
  )
}

function hasFrameMapping(callback: SgNode, input: string, parameter: string) {
  return callback.findAll({ rule: { kind: 'variable_declarator' } }).some(
    (item) =>
      nodeName(item) === input &&
      item
        .field('value')
        ?.text()
        .includes(parameter + '.frames.map') &&
      item.field('value')?.text().includes('url: frame.url'),
  )
}

function thenWriteBindings(callback: SgNode, receiver: SgNode, issuer: string, setter: string) {
  const parameter = callbackParameter(callback)
  if (!parameter) return []
  const issued = receiver.field('arguments')?.text() ?? ''
  const result: Binding[] = []
  const writes = callback
    .findAll({ rule: { kind: 'call_expression' } })
    .filter(
      (item) =>
        callee(item) === setter || nodes(item, 'call_expression').some((call) => callee(call) === setter),
    )
  for (const write of writes) {
    const input = writeInput(write, setter)
    if (!input) continue
    if (setterWrite(input, parameter, issuer)) result.push({ issuer })
    if (issued.includes("'/frames'") && hasFrameMapping(callback, input, parameter))
      result.push({ issuer, endpoint: '/frames' })
  }
  return result
}

function thenBindings(scan: MediaScan, path: string, call: SgNode, setter: string): Binding[] {
  const member = call.field('function')
  if (member?.kind() !== 'member_expression' || member.field('property')?.text() !== 'then') return []
  const receiver = member.field('object')
  const callback = firstArgument(call)
  if (!callback || receiver?.kind() !== 'call_expression') return []
  const issuer = callee(receiver)
  const imports = scan.links.get(path) ?? new Map<string, string>()
  if (!linkHas(imports, issuer)) return []
  return thenWriteBindings(callback, receiver, issuer, setter)
}

export function stateBindings(scan: MediaScan, path: string, fn: SgNode, variable: string): Binding[] {
  const found = useStateVariable(fn, variable)
  if (!found) return []
  const result: Binding[] = []
  for (const call of nodes(fn, 'call_expression')) {
    result.push(...directSetterBinding(scan, path, fn, call, found.setter))
    result.push(...thenBindings(scan, path, call, found.setter))
  }
  result.push(...wrapperBindings(scan, path, fn, found.setter))
  return dedupeBindings(result)
}

function hookSetterBinding(scan: MediaScan, path: string, fn: SgNode, setter: string) {
  for (const call of nodes(fn, 'call_expression')) {
    if (callee(call) !== setter) continue
    const arg = firstArgument(call)
    const issuer = callName(variableValue(fn, arg?.text() ?? ''))
    if (!issuer) continue
    const resolved = callIssuer(scan.modules, path, issuer)
    if (resolved) return { issuer: resolved }
  }
  return undefined
}

function pairNestedBinding(scan: MediaScan, path: string, fn: SgNode, pair: SgNode, seen: Set<string>) {
  const member = /^(\w+)\.(\w+)$/u.exec(pair.field('value')?.text() ?? '')
  if (!member?.[1] || !member[2]) return undefined
  const hook = callName(variableValue(fn, member[1]))
  if (!hook || !scan.modules.functionNode(path, hook)) return undefined
  return hookIssuer(scan, path, hook, member[2], seen)
}

function nestedHookBinding(scan: MediaScan, path: string, fn: SgNode, property: string, seen: Set<string>) {
  for (const ret of nodes(fn, 'return_statement')) {
    for (const pair of nodes(ret, 'pair')) {
      if (pair.field('key')?.text() !== property) continue
      const nested = pairNestedBinding(scan, path, fn, pair, seen)
      if (nested) return nested
    }
  }
  return undefined
}

export function hookIssuer(
  scan: MediaScan,
  path: string,
  fnName: string,
  property: string,
  seen = new Set<string>(),
): Binding | undefined {
  const key = path + ':' + fnName + ':' + property
  if (seen.has(key)) return undefined
  seen.add(key)
  const fn = scan.modules.functionNode(path, fnName)
  if (!fn) return undefined
  const state = useStateVariable(fn, property)
  if (state) {
    const found = hookSetterBinding(scan, path, fn, state.setter)
    if (found) return found
  }
  return nestedHookBinding(scan, path, fn, property, seen)
}
