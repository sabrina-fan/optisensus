import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import * as ts from 'typescript/unstable/ast'
import { SymbolFlags, type Checker, type Project } from 'typescript/unstable/sync'

export function nodes<T extends ts.Node>(root: ts.Node, match: (node: ts.Node) => node is T) {
  const found: T[] = []
  function visit(node: ts.Node) {
    if (match(node)) found.push(node)
    node.forEachChild(visit)
  }
  visit(root)
  return found
}

export function declaration(checker: Checker, node: ts.Node) {
  const symbol = checker.getSymbolAtLocation(node)
  assert(symbol, node.getText())
  const target = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  const value = target.valueDeclaration?.resolve()
  assert(value, node.getText())
  return value
}

function controllers(checker: Checker, node: ts.Node): ts.ClassDeclaration[] {
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((n) => controllers(checker, n))
  if (ts.isSpreadElement(node)) return controllers(checker, node.expression)
  const value = declaration(checker, node)
  if (ts.isVariableDeclaration(value) && value.initializer) return controllers(checker, value.initializer)
  assert(ts.isClassDeclaration(value), node.getText())
  return [value]
}

function pathOf(checker: Checker, node?: ts.Node): string {
  if (!node) return ''
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isTemplateExpression(node))
    return (
      node.head.text + node.templateSpans.map((s) => pathOf(checker, s.expression) + s.literal.text).join('')
    )
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return pathOf(checker, node.left) + pathOf(checker, node.right)
  return referencedPath(checker, node)
}

function referencedPath(checker: Checker, node: ts.Node): string {
  if (ts.isIdentifier(node)) {
    const value = declaration(checker, node)
    if (ts.isVariableDeclaration(value) && value.initializer) return pathOf(checker, value.initializer)
  }
  if (ts.isCallExpression(node)) return slicedPath(checker, node)
  throw new Error('无法解析路由 ' + node.getText())
}

function slicedPath(checker: Checker, node: ts.CallExpression): string {
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'slice' &&
    node.arguments[0]?.getText() === '0'
  ) {
    const suffix = /^-'([^']+)'\.length$/u.exec(node.arguments[1]?.getText() ?? '')?.[1]
    if (suffix) return pathOf(checker, node.expression.expression).slice(0, -suffix.length)
  }
  throw new Error('无法解析路由 ' + node.getText())
}

function decorators(node: ts.Node) {
  const calls: ts.CallExpression[] = []
  node.forEachChild((child) => {
    if (ts.isDecorator(child) && ts.isCallExpression(child.expression)) calls.push(child.expression)
  })
  return calls
}

function methods(checker: Checker, controller: ts.ClassDeclaration): ts.MethodDeclaration[] {
  const own = controller.members.filter(ts.isMethodDeclaration)
  const base = controller.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]
  if (!base) return own
  const parent = declaration(checker, base.expression)
  assert(ts.isClassDeclaration(parent))
  return [
    ...own,
    ...methods(checker, parent).filter((m) => !own.some((n) => n.name.getText() === m.name.getText())),
  ]
}

export type Route = { route: string; handler: string; node: ts.MethodDeclaration }
function registeredControllers(project: Project) {
  const root = project.program.getSourceFile(resolve('apps/api/src/app.module.ts'))
  assert(root)
  const registration = nodes(root, ts.isPropertyAssignment).filter((p) => p.name.getText() === 'controllers')
  assert(registration.length === 1 && registration[0])
  return controllers(project.checker, registration[0].initializer)
}

export function mounted(project: Project) {
  const routes: Route[] = []
  for (const controller of registeredControllers(project)) {
    const prefix = decorators(controller).find((c) => c.expression.getText() === 'Controller')
    assert(prefix, controller.name?.getText())
    for (const node of methods(project.checker, controller)) {
      for (const call of decorators(node)) {
        const method = call.expression.getText()
        if (method === 'Header') continue
        assert(/^(Get|Post|Patch|Put|Delete)$/u.test(method), call.getText())
        const arg = call.arguments[0]
        for (const entry of arg && ts.isArrayLiteralExpression(arg) ? arg.elements : [arg]) {
          const path = [pathOf(project.checker, prefix.arguments[0]), pathOf(project.checker, entry)]
            .join('/')
            .replace(/^\/+|\/+$/gu, '')
          routes.push({
            route: method.toUpperCase() + ' /' + path,
            handler: controller.name?.getText() + '.' + node.name.getText(),
            node,
          })
        }
      }
    }
  }
  return routes.sort((a, b) => (a.route < b.route ? -1 : a.route > b.route ? 1 : 0))
}
