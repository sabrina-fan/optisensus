import type { SgNode } from '@ast-grep/napi'
import { callee, firstArgument, nodes, unwrap, variableValue } from './business-api-media-ast.mts'
import type { Binding, MediaModules, MediaScan } from './business-api-media-types.mts'

export function callName(value: SgNode | null | undefined): string | undefined {
  if (!value) return undefined
  const target = value.kind() === 'await_expression' ? nodes(value, 'call_expression')[0] : value
  return target?.kind() === 'call_expression' ? callee(target) : undefined
}

export function callIssuer(modules: MediaModules, file: string, symbol: string) {
  if (/^use[A-Z]/u.test(symbol)) {
    const actual = modules.functionIssuers(file, symbol)[0]
    if (actual) return actual
  }
  return modules.networkReachable(file, symbol) ? symbol : undefined
}

export function callTargetFile(scan: MediaScan, path: string, symbol: string) {
  const imported = scan.links.get(path)?.get(symbol)
  if (imported) return imported
  return scan.modules.functionNode(path, symbol) ? path : ''
}

export function dedupeBindings(values: Binding[]) {
  const seen = new Set<string>()
  return values.filter((value) => {
    const key = [value.issuer ?? '', value.field ?? '', value.endpoint ?? ''].join('|')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function callExpressionIssuers(
  scan: MediaScan,
  path: string,
  ownerFn: SgNode,
  node: SgNode,
  seen: Set<string>,
) {
  const target = node.field('function')?.text() ?? ''
  if (/^\w+$/u.test(target) && scan.modules.functionNode(path, target))
    return functionIssuers(scan, path, target, seen)
  const issuer = scan.modules.requestIssuer(path, ownerFn, node)
  return issuer ? [issuer] : []
}

function memberExpressionIssuers(
  scan: MediaScan,
  path: string,
  ownerFn: SgNode,
  node: SgNode,
  seen: Set<string>,
) {
  const property = node.field('property')?.text() ?? ''
  const base = node.field('object')?.text() ?? ''
  if ((property !== 'url' && !property.endsWith('Url')) || !/^\w+$/u.test(base)) return []
  return expressionIssuers(scan, path, ownerFn, variableValue(ownerFn, base), seen)
}

function identifierIssuers(scan: MediaScan, path: string, ownerFn: SgNode, node: SgNode, seen: Set<string>) {
  const local = variableValue(ownerFn, node.text())
  if (local) return expressionIssuers(scan, path, ownerFn, local, seen)
  return scan.modules.functionNode(path, node.text()) ? functionIssuers(scan, path, node.text(), seen) : []
}

export function functionIssuers(
  scan: MediaScan,
  path: string,
  fnName: string,
  seen = new Set<string>(),
): string[] {
  const key = path + ':' + fnName
  if (seen.has(key)) return []
  seen.add(key)
  const fn = scan.modules.functionNode(path, fnName)
  if (!fn) return []
  const result: string[] = []
  for (const ret of nodes(fn, 'return_statement')) {
    const value = ret.children().find((child) => child.isNamed())
    result.push(...expressionIssuers(scan, path, fn, value, seen))
  }
  return result
}

export function expressionIssuers(
  scan: MediaScan,
  path: string,
  ownerFn: SgNode,
  value: SgNode | null | undefined,
  seen: Set<string>,
): string[] {
  const node = unwrap(value)
  if (!node) return []
  if (node.kind() === 'call_expression') return callExpressionIssuers(scan, path, ownerFn, node, seen)
  if (node.kind() === 'member_expression') return memberExpressionIssuers(scan, path, ownerFn, node, seen)
  if (node.kind() === 'identifier') return identifierIssuers(scan, path, ownerFn, node, seen)
  return []
}

export function workIssuers(
  scan: MediaScan,
  path: string,
  ownerFn: SgNode,
  value: SgNode | null | undefined,
  seen: Set<string>,
): string[] {
  const node = unwrap(value)
  if (!node) return []
  if (node.kind() !== 'arrow_function' && node.kind() !== 'function_expression')
    return expressionIssuers(scan, path, ownerFn, node, seen)
  const body =
    node.field('body') ??
    node
      .children()
      .filter((child) => child.isNamed())
      .at(-1)
  if (!body) return []
  if (body.kind() !== 'statement_block') return expressionIssuers(scan, path, node, body, seen)
  return nodes(body, 'return_statement').flatMap((ret) =>
    expressionIssuers(
      scan,
      path,
      node,
      ret.children().find((child) => child.isNamed()),
      seen,
    ),
  )
}

function callbackParameter(success: SgNode) {
  return (
    success.field('parameter')?.text() ??
    success
      .field('parameters')
      ?.children()
      .filter((child) => child.isNamed())[0]
      ?.field('pattern')
      ?.text()
  )
}

function setterCall(call: SgNode, setter: string, parameter: string) {
  if (callee(call) !== setter) return false
  const input = unwrap(firstArgument(call))?.text() ?? ''
  return input === parameter || input === parameter + '.url'
}

function consumesSetter(success: SgNode | null | undefined, setter: string) {
  if (!success) return false
  if (success.kind() === 'identifier') return success.text() === setter
  if (success.kind() !== 'arrow_function' && success.kind() !== 'function_expression') return false
  const parameter = callbackParameter(success)
  if (!parameter) return false
  return nodes(success, 'call_expression').some((call) => setterCall(call, setter, parameter))
}

function wrapperCallBindings(
  scan: MediaScan,
  path: string,
  fn: SgNode,
  object: SgNode,
  setter: string,
): Binding[] {
  const pairs = object.children().filter((child) => child.kind() === 'pair')
  const work = pairs.find((pair) => pair.field('key')?.text() === 'work')?.field('value')
  const success = pairs.find((pair) => pair.field('key')?.text() === 'success')?.field('value')
  if (!work || !consumesSetter(success, setter)) return []
  return workIssuers(scan, path, fn, work, new Set()).map((issuer) => ({ issuer }))
}

export function wrapperBindings(scan: MediaScan, path: string, fn: SgNode, setter: string) {
  const result: Binding[] = []
  for (const call of nodes(fn, 'call_expression')) {
    const object = call
      .field('arguments')
      ?.children()
      .find((child) => child.isNamed() && child.kind() === 'object')
    if (object) result.push(...wrapperCallBindings(scan, path, fn, object, setter))
  }
  return result
}
