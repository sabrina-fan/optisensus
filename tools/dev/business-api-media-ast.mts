import type { SgNode } from '@ast-grep/napi'
import { dirname, join } from 'node:path'

export const nodes = (root: SgNode, kind: string) => root.findAll({ rule: { kind } })
export const nodeName = (node: SgNode) => node.field('name')?.text() ?? ''
export const owner = (node: SgNode) => node.ancestors().find((item) => item.kind() === 'function_declaration')
export const firstArgument = (call: SgNode): SgNode | undefined =>
  call
    .field('arguments')
    ?.children()
    .find((node) => node.kind() === 'arrow_function') ??
  call
    .field('arguments')
    ?.children()
    .find((node) => node.isNamed()) ??
  undefined
export const callee = (call: SgNode) => call.field('function')?.text() ?? ''
export const linkHas = (links: Map<string, string>, symbol: string) =>
  links.has(symbol) || links.has(symbol.split('.').at(-1)!)

export function unwrap(node: SgNode | null | undefined): SgNode | undefined {
  let current = node
  while (current && (current.kind() === 'parenthesized_expression' || current.kind() === 'await_expression'))
    current = current.children().find((child) => child.isNamed())
  return current ?? undefined
}

export function variableValue(fn: SgNode | undefined, variable: string) {
  if (!fn) return undefined
  return nodes(fn, 'variable_declarator')
    .find((item) => nodeName(item) === variable)
    ?.field('value')
}

export function importTarget(path: string, item: SgNode) {
  const spec = item
    .ancestors()
    .find((node) => node.kind() === 'import_statement')
    ?.field('source')
    ?.text()
    .slice(1, -1)
  if (!spec?.startsWith('.')) return ''
  const file = join(dirname(path), spec)
  return file.startsWith('apps/web/') ? file : ''
}
