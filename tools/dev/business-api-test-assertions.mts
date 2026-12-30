import { Lang, parse, type SgNode } from '@ast-grep/napi'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function nodes(root: SgNode, kind: string) {
  return root.findAll({ rule: { kind } })
}

function assertsValue(call: SgNode) {
  const args =
    call
      .field('arguments')
      ?.children()
      .filter((n) => n.isNamed()) ?? []
  if (args[0] && args[0].text() === args[1]?.text()) return false
  return args.some(
    (n) => !['string', 'number', 'true', 'false', 'null', 'undefined', 'comment'].includes(String(n.kind())),
  )
}

function trivial(call: SgNode, fn: string) {
  if (/\.(?:toBeEnabled|toBeVisible|toBeDisabled|toBeHidden|toBeOK|toBeAttached)$/u.test(fn)) return true
  if (/^(?:expect|assert(?:\.\w+)?)\(\s*\w+\.(?:status|ok)(?:\(\))?\s*[,)]/u.test(call.text())) return true
  const subject = /^expect\((\w+)\)\.to(?:Be|Equal|StrictEqual)$/u.exec(fn)?.[1]
  if (subject && call.field('arguments')?.text() === '(' + subject + ')') return true
  return false
}

export function assertion(call: SgNode) {
  if (call.ancestors().some((n) => n.kind() === 'if_statement' && n.field('condition')?.text() === '(false)'))
    return false
  const fn = call.field('function')?.text() ?? ''
  if (trivial(call, fn)) return false
  if (/^expect\([\s\S]+\)(?:\.\w+)*\.to[A-Z]\w+$/u.test(fn))
    return !/^expect\(\s*(?:true|false|null|undefined|\d+|['"][^'"]*['"])\s*\)/u.test(fn)
  if (!/^assert(?:\.\w+)?$/u.test(fn)) return false
  return assertsValue(call)
}

export const read = (path: string) => readFileSync(path, 'utf8')

export const scopes = new Set([
  'function_declaration',
  'arrow_function',
  'function_expression',
  'method_definition',
])
function exitsBefore(ancestor: SgNode, call: SgNode) {
  return (
    ancestor.kind() === 'statement_block' &&
    ancestor
      .children()
      .some(
        (item) =>
          ['return_statement', 'throw_statement'].includes(String(item.kind())) &&
          item.range().end.index <= call.range().start.index,
      )
  )
}

export function liveCalls(body: SgNode) {
  return nodes(body, 'call_expression').filter((call) => {
    for (const ancestor of call.ancestors()) {
      if (ancestor.id() === body.id()) break
      if (scopes.has(String(ancestor.kind()))) return false
      if (ancestor.kind() === 'binary_expression' && /^false\s*&&/u.test(ancestor.text())) return false
      if (ancestor.kind() === 'if_statement' && ancestor.field('condition')?.text() === '(false)')
        return false
      if (exitsBefore(ancestor, call)) return false
    }
    return true
  })
}

type Imports = Map<string, { name: string; spec: string }>

function registerBindings(statement: SgNode, spec: string, result: Imports) {
  for (const item of nodes(statement, 'import_specifier')) {
    const name = item.field('name')?.text()
    if (name && !item.text().startsWith('type '))
      result.set(item.field('alias')?.text() ?? name, { name, spec })
  }
  registerDefaultBindings(statement, spec, result)
}

function registerDefaultBindings(statement: SgNode, spec: string, result: Imports) {
  const id = nodes(statement, 'import_clause')[0]
    ?.children()
    .find((n) => n.kind() === 'identifier')
  if (id) result.set(id.text(), { name: 'default', spec })
  const ns = nodes(statement, 'namespace_import')[0]
  const alias = ns && nodes(ns, 'identifier')[0]?.text()
  if (alias) result.set(alias, { name: '*', spec })
}

export function bindings(root: SgNode) {
  const result: Imports = new Map()
  for (const statement of nodes(root, 'import_statement')) {
    const spec = statement.field('source')?.text().slice(1, -1)
    if (!spec || statement.text().startsWith('import type ')) continue
    registerBindings(statement, spec, result)
  }
  return result
}

function support(path: string, spec: string) {
  const target = join(dirname(path), spec)
  return spec.startsWith('.') && /^apps\/(?:web|api)\/test\/.+\.[cm]?ts$/u.test(target) && existsSync(target)
    ? target
    : undefined
}

function extendedBase(declaration: SgNode | undefined) {
  const name = declaration?.field('value')?.field('function')?.text() ?? ''
  return /^(\w+)\.extend$/u.exec(name)?.[1]
}

function fixtureTest(statement: SgNode, imports: Imports) {
  const declaration = nodes(statement, 'variable_declarator')[0]
  const base = extendedBase(declaration)
  const origin = base && imports.get(base)
  return (
    declaration?.field('name')?.text() === 'test' &&
    origin &&
    origin.spec === '@playwright/test' &&
    origin.name === 'test'
  )
}

function frameworkBinding(local: string, name: string, spec: string) {
  if (spec === 'node:test') return (name === local || name === 'default') && ['it', 'test'].includes(local)
  if (spec === 'node:assert/strict') return name === 'default' && local === 'assert'
  return (spec === 'vitest' || spec === '@playwright/test') && local === name
}

function fixtureBinding(file: string, local: string) {
  const fixture = parse(Lang.TypeScript, read(file)).root()
  const imports = bindings(fixture)
  return nodes(fixture, 'export_statement').some((statement) => {
    if (statement.field('source')) return false
    if (local === 'test') return fixtureTest(statement, imports)
    const origin = imports.get(local)
    return (
      local === 'expect' &&
      origin?.spec === '@playwright/test' &&
      origin.name === 'expect' &&
      nodes(statement, 'export_specifier').some((item) => item.text() === 'expect')
    )
  })
}

export function trusted(root: SgNode, path: string) {
  const names = new Set<string>()
  const localImports = bindings(root)
  if (root.children().some((n) => n.kind() === 'lexical_declaration' && fixtureTest(n, localImports)))
    names.add('test')
  for (const [local, { name, spec }] of localImports) {
    if (!['test', 'it', 'expect', 'assert'].includes(local)) continue
    if (frameworkBinding(local, name, spec)) {
      names.add(local)
      continue
    }
    const file = support(path, spec)
    if (file && name === local && fixtureBinding(file, local)) names.add(local)
  }
  return names
}

export function shadows(body: SgNode, name: string) {
  return ['variable_declarator', 'function_declaration', 'required_parameter'].some((kind) =>
    nodes(body, kind).some((n) => (n.field('name') ?? n.field('pattern'))?.text() === name),
  )
}

type AssertionScope = { root: SgNode; path: string; seen: Set<string> }

const fn = (call: SgNode) => call.field('function')?.text() ?? ''

function forwarded(call: SgNode, helper: SgNode, context: AssertionScope) {
  const params =
    helper
      .field('parameters')
      ?.children()
      .filter((item) => item.isNamed()) ?? []
  const args =
    call
      .field('arguments')
      ?.children()
      .filter((item) => item.isNamed()) ?? []
  const { root, path, seen } = context
  return args.some((arg, index) => {
    if (arg.kind() !== 'arrow_function') return false
    const param = params[index]?.field('pattern')?.text()
    return (
      !!param &&
      liveCalls(helper).some((invocation) => fn(invocation) === param) &&
      hasAssertion(arg, root, path, seen)
    )
  })
}

function helperAssertion(call: SgNode, context: AssertionScope, dependencies: Imports): boolean {
  const { root, path, seen } = context
  const name = fn(call)
  if (!/^\w+$/u.test(name) || ['test', 'expect', 'assert'].includes(name)) return false
  const dep = dependencies.get(name)
  const file = dep ? support(path, dep.spec) : path
  if (file === undefined || seen.has(file + ':' + name)) return false
  const module = file === path ? root : parse(Lang.TypeScript, read(file)).root()
  const helper = nodes(module, 'function_declaration').find(
    (node) => node.field('name')?.text() === (dep?.name ?? name),
  )
  if (!helper) return false
  const next = new Set(seen).add(file + ':' + name)
  return hasAssertion(helper, module, file, next) || forwarded(call, helper, { root, path, seen: next })
}

export function hasAssertion(body: SgNode, root: SgNode, path: string, seen: Set<string>): boolean {
  const calls = liveCalls(body)
  const names = trusted(root, path)
  if (calls.some((c) => /^(?:test|it)\.(?:skip|fixme)$/u.test(fn(c)))) return false
  if (!calls.some((c) => !/^(?:assert|expect)\b/u.test(fn(c)))) return false
  if (
    calls.some((c) => {
      if (!assertion(c)) return false
      const name = fn(c).startsWith('expect') ? 'expect' : 'assert'
      return names.has(name) && !shadows(body, name)
    })
  )
    return true
  const dependencies = bindings(root)
  return calls.some((call) => helperAssertion(call, { root, path, seen }, dependencies))
}
