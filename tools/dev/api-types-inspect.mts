import { parsedValue } from './api-types-shapes.mts'
import { relative } from 'node:path'
import * as ts from 'typescript/unstable/ast'
import { SymbolFlags, type Checker, type Type } from 'typescript/unstable/sync'
import { nodes, type Route } from './api-types-routes.mts'

export function location(node: ts.Node) {
  const f = node.getSourceFile()
  return (
    relative(process.cwd(), f.fileName).replaceAll('\\', '/') +
    ':' +
    (f.getLineAndCharacterOfPosition(node.getStart()).line + 1)
  )
}
export function target(checker: Checker, expr: ts.Node) {
  const symbol = checker.getSymbolAtLocation(expr)
  if (!symbol) return undefined
  const actual = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  const decl = actual.valueDeclaration?.resolve()
  if (decl?.getSourceFile().fileName.replaceAll('\\', '/').includes('/apps/api/src/')) return decl
  return undefined
}

function calls(node: ts.Node) {
  return nodes(node, ts.isCallExpression).filter((call) => {
    const parent = call.parent
    if (ts.isReturnStatement(parent) || ts.isArrowFunction(parent)) return true
    return ts.isAwaitExpression(parent) && ts.isReturnStatement(parent.parent)
  })
}

function handlers(checker: Checker, start: ts.Node) {
  const seen = new Set<ts.Node>()
  function visit(node: ts.Node, depth: number) {
    if (seen.has(node) || depth > 5) return
    seen.add(node)
    for (const call of calls(node)) {
      const decl = target(checker, call.expression)
      if (!decl || (!ts.isMethodDeclaration(decl) && !ts.isFunctionDeclaration(decl))) continue
      visit(decl, depth + 1)
    }
  }
  visit(start, 0)
  return [...seen]
}

export function property(node: ts.ObjectLiteralExpression, name: string) {
  const p = node.properties.find((item) => 'name' in item && item.name?.getText() === name)
  if (p && ts.isPropertyAssignment(p)) return p.initializer
  if (p && ts.isShorthandPropertyAssignment(p)) return p.name
  return undefined
}

function codes(expr: ts.Node): number[] {
  if (ts.isNumericLiteral(expr)) return [Number(expr.text)]
  if (ts.isConditionalExpression(expr)) return [...codes(expr.whenTrue), ...codes(expr.whenFalse)]
  return []
}

export type Evidence = { source: string; type: Type; label: string; channel?: 'body' | 'query' }
function successBody(checker: Checker, body: ts.Node) {
  if (ts.isObjectLiteralExpression(body)) return property(body, 'status')?.getText() === "'ok'"
  if (!ts.isAwaitExpression(body) || !ts.isCallExpression(body.expression)) return false
  const decl = target(checker, body.expression.expression)
  return (
    decl &&
    nodes(decl, ts.isReturnStatement).some(
      (s) =>
        s.expression &&
        ts.isObjectLiteralExpression(s.expression) &&
        property(s.expression, 'status')?.getText() === "'ok'",
    )
  )
}

function parserResult(call: ts.CallExpression) {
  const parent = call.parent
  return ts.isCallExpression(parent) &&
    /parseJm|inputOf|parseBody|requireParsed/u.test(parent.expression.getText())
    ? parent
    : call
}

export function httpBodies(checker: Checker, node: ts.Node) {
  const success: Evidence[] = []
  const failure: Evidence[] = []
  const gaps: string[] = []
  for (const obj of nodes(node, ts.isObjectLiteralExpression)) {
    const body = property(obj, 'body')
    const status = property(obj, 'status')
    if (!body || !status) continue
    const type = checker.getTypeAtLocation(body)
    if (!type) continue
    const values = codes(status)
    const evidence = { source: location(body), type, label: values.join('|') }
    if (values.length && values.every((v) => v >= 200 && v < 300)) success.push(evidence)
    else if (values.length && values.every((v) => v >= 400)) failure.push(evidence)
    else if (successBody(checker, body)) success.push({ ...evidence, label: 'dynamic' })
    else gaps.push('动态 HTTP 状态 ' + location(status))
  }
  return { success, failure, gaps }
}

function argumentsOf(checker: Checker, node: ts.Node) {
  const result: Evidence[] = []
  for (const call of nodes(node, ts.isCallExpression)) {
    const label = call.expression.getText()
    if (!/(?:^|\.)(?:parse|read|validate|require)\w*/u.test(label)) continue
    const raw = call.arguments[0]?.getText()
    if (!raw || !/(?:^|\.)(body|query|rawBody)$/u.test(raw)) continue
    const type = checker.getTypeAtLocation(parserResult(call))
    if (type)
      result.push({
        label,
        source: location(call),
        channel: raw.endsWith('query') ? 'query' : 'body',
        type: parsedValue(checker, checker.getNonNullableType(type) ?? type),
      })
  }
  return result
}

export function inspectRoute(checker: Checker, route: Route) {
  const chain = handlers(checker, route.node)
  const replies = chain.map((n) => httpBodies(checker, n))
  const parsed = chain.flatMap((n) => argumentsOf(checker, n))
  const guards = chain.flatMap((n) =>
    nodes(n, ts.isCallExpression)
      .filter((c) => /\.(?:authorize\w*|requireManager|with\w*Scope|deny)$/u.test(c.expression.getText()))
      .map((c) => ({ source: location(c), call: c.expression.getText() })),
  )
  const transport = route.node.getText()
  return {
    chain,
    success: replies.flatMap((r) => r.success),
    failure: replies.flatMap((r) => r.failure),
    gaps: replies.flatMap((r) => r.gaps),
    parsed,
    guards,
    body: /\.body\b/u.test(transport),
    query: /\.query\b|queryOf\(/u.test(transport),
    http: /\bexecuteHttpResult\(/u.test(transport),
  }
}
