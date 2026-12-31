import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import * as ts from 'typescript/unstable/ast'
import type { Checker, Project } from 'typescript/unstable/sync'
import { nodes } from './api-types-routes.mts'
import { location, property, target } from './api-types-inspect.mts'
import type { Shapes } from './api-types-shapes.mts'

type Rule = { code: string; status: number; source: string }
function numeric(expr?: ts.Node) {
  if (expr && ts.isNumericLiteral(expr)) return Number(expr.text)
  return undefined
}
function table(node: ts.Node) {
  const rules: Rule[] = []
  for (const item of nodes(node, ts.isPropertyAssignment)) {
    const code = item.name.getText().replace(/['"]/gu, '')
    if (!/^[A-Z][A-Z_0-9]+$/u.test(code)) continue
    const value = item.initializer
    const status = numeric(ts.isObjectLiteralExpression(value) ? property(value, 'status') : value)
    if (status && status >= 400 && status < 600) rules.push({ code, status, source: location(item) })
  }
  return rules
}

function denied(checker: Checker, call: ts.CallExpression) {
  const message = call.arguments[3]
  if (!message || !ts.isObjectLiteralExpression(message)) return undefined
  const code = property(message, 'code')
  if (!code || !ts.isStringLiteral(code)) return undefined
  const explicit = property(message, 'status')
  const method = target(checker, call.expression)
  if (!method) return undefined
  const fallback = nodes(method, ts.isBinaryExpression).find(
    (e) =>
      e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken && e.left.getText() === 'failure.status',
  )
  const status = numeric(explicit ?? fallback?.right)
  if (status) return { code: code.text, status, source: location(code) }
  return undefined
}

function direct(checker: Checker, call: ts.CallExpression) {
  const name = call.expression.getText()
  if (name.endsWith('.deny')) return denied(checker, call)
  const code = call.arguments[0]
  const status = numeric(call.arguments[2])
  if (name === 'accessFail' && code && ts.isStringLiteral(code) && status)
    return { code: code.text, status, source: location(code) }
  return undefined
}

// 只标为关联策略的候选错误集合。通用守卫表并不证明每个动作都能触发每个错误。
export function policies(checker: Checker) {
  const cache = new Map<ts.Node, { rules: Rule[]; next: ts.Node[] }>()
  function inspect(node: ts.Node) {
    const hit = cache.get(node)
    if (hit) return hit
    const rules = table(node)
    const next: ts.Node[] = []
    for (const access of nodes(node, ts.isElementAccessExpression)) {
      if (!/fail|status|error/iu.test(access.expression.getText())) continue
      const decl = target(checker, access.expression)
      if (decl) rules.push(...table(decl))
    }
    for (const call of nodes(node, ts.isCallExpression)) {
      const rule = direct(checker, call)
      if (rule) rules.push(rule)
      if (!/fail|error|deny|authorize|require|guard|checkAccess/iu.test(call.expression.getText())) continue
      const decl = target(checker, call.expression)
      if (decl) next.push(decl)
    }
    cache.set(node, { rules, next })
    return { rules, next }
  }
  return (chain: ts.Node[]) => {
    const seen = new Set(chain)
    const unique = new Map<string, Rule>()
    for (const node of seen) {
      const { rules, next } = inspect(node)
      for (const rule of rules) unique.set(rule.source, rule)
      for (const decl of next) seen.add(decl)
    }
    return [...unique.values()]
  }
}

export function envelopes(project: Project, pool: Shapes) {
  const file = project.program.getSourceFile(resolve('apps/api/src/http-result.ts'))
  assert(file)
  const sender = nodes(file, ts.isFunctionDeclaration).find((f) => f.name?.text === 'sendHttpFailure')
  assert(sender)
  const shapes = nodes(sender, ts.isObjectLiteralExpression).flatMap((obj) => {
    const body = property(obj, 'body')
    const status = property(obj, 'status')
    if (!body || !status) return []
    const type = project.checker.getTypeAtLocation(body)
    assert(type)
    const shape = pool.strict(type)
    assert(shape.text, location(body))
    return [{ status: status.getText(), body: shape.text, source: location(body) }]
  })
  assert(shapes.length)
  return shapes
}
