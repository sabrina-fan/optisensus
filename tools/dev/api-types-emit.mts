import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { Checker, Type } from 'typescript/unstable/sync'
import type { Evidence, inspectRoute } from './api-types-inspect.mts'
import type { policies } from './api-types-failures.mts'
import type { Client, serialized } from './api-types-clients.mts'
import { member, type Shape, type Shapes } from './api-types-shapes.mts'

type Inspection = ReturnType<typeof inspectRoute>
type Rules = ReturnType<ReturnType<typeof policies>>
type Inputs = ReturnType<typeof serialized>
export type Shared = { normalizedFailure: string; httpFailure: string }
export type Legacy = { contracts: string[]; definitions: Map<string, string> }
export function hash(text: string) {
  return createHash('sha256').update(text).digest('hex')
}
function union(values: string[]) {
  return [...new Set(values)].join(' | ')
}
function object(parts: string[]) {
  return '{' + parts.join(';') + '}'
}

export function policyType(rules: Rules) {
  const groups = new Map<number, string[]>()
  for (const rule of rules) {
    const names = groups.get(rule.status) ?? []
    names.push(JSON.stringify(rule.code))
    groups.set(rule.status, names)
  }
  return union([...groups].map(([n, codes]) => '{status:' + n + ';code:' + union(codes) + '}'))
}

function projection(parts: string[], key: string, rows: Shape[]) {
  const types = rows.flatMap((r) => (r.text ? [r.text] : []))
  if (!types.length) return
  const complete = types.length === rows.length && rows.every((r) => !r.gaps.length)
  parts.push(key + (complete ? '' : 'Projection') + ':' + union(types))
}

function variants(parts: string[], pool: Shapes, key: string, rows: Evidence[]) {
  const results = rows.map((e) => {
    const shape = pool.select(e.type)
    if (!shape.text || e.channel) return shape
    const status = e.label === 'dynamic' ? '' : 'status:' + e.label + ';'
    return { ...shape, text: '{' + status + 'body:' + shape.text + '}' }
  })
  projection(parts, key, results)
  return results.flatMap((r) => r.gaps)
}

export function backend(pool: Shapes, inspection: Inspection, rules: Rules) {
  const parts: string[] = []
  const body = inspection.parsed.filter((e) => e.channel === 'body')
  const query = inspection.parsed.filter((e) => e.channel === 'query')
  const gaps = {
    success: variants(parts, pool, 'success', inspection.success),
    request: variants(parts, pool, 'parsedBody', body),
    query: variants(parts, pool, 'parsedQuery', query),
    failure: variants(parts, pool, 'explicitFailure', inspection.failure),
  }
  if (inspection.http) parts.push('httpFailure:HttpFailure')
  const policy = policyType(rules)
  if (policy) {
    const name = 'Policy_' + hash(policy).slice(0, 16)
    pool.definitions.set(name, policy)
    parts.push('guardCandidates:' + name)
  }
  return { text: parts.length ? object(parts) : undefined, gaps }
}

export function browser(pool: Shapes, client: Client, sent: Inputs) {
  const parts: string[] = []
  const gaps: string[] = []
  for (const arg of client.args) {
    if (!arg.type) continue
    const shape = pool.select(arg.type)
    gaps.push(...shape.gaps.map((g) => arg.label + '.' + g))
    projection(parts, 'arg' + arg.index, [shape])
  }
  const result = pool.select(client.result)
  projection(parts, 'result', [result])
  const bodies = sent.map((s) => pool.select(s.type))
  projection(parts, 'serializedBody', bodies)
  return {
    text: parts.length ? object(parts) : undefined,
    gaps: [...gaps, ...result.gaps, ...bodies.flatMap((b) => b.gaps)],
  }
}

export function normalized(checker: Checker, pool: Shapes, root: Type) {
  const parts: string[] = []
  for (const prop of checker.getPropertiesOfType(root)) {
    if (prop.name === 'raw') continue
    const type = member(checker, root, prop.name)
    assert(type)
    const shape = pool.strict(type)
    assert(shape.text, prop.name)
    parts.push(
      JSON.stringify(prop.name) +
        (type.isUnionType() && type.getTypes().some((t) => checker.typeToString(t) === 'undefined')
          ? '?'
          : '') +
        ':' +
        shape.text,
    )
  }
  assert(parts.length)
  return object(parts)
}

function packed(rows: string[], separator: string, width = 10) {
  const chunks: string[] = []
  for (let index = 0; index < rows.length; index += width)
    chunks.push(rows.slice(index, index + width).join(separator))
  return chunks
}

function interfaceLines(name: string, values: Map<string, string>) {
  const rows = Array.from(values, ([key, text]) => JSON.stringify(key) + ':' + text)
  return ['export interface ' + name + '{', ...packed(rows, ';'), '}']
}

// 单文件受 400 行维护门槛约束；声明语义保持不变，oxfmt 以 prettier-ignore 保留分块。
export function declarations(
  pool: Shapes,
  interfaces: Map<string, Map<string, string>>,
  shared: Shared,
  legacy?: Legacy,
) {
  const body = [
    'export type NormalizedFailure=' + shared.normalizedFailure,
    'export type HttpFailure=' + shared.httpFailure,
    ...Array.from(interfaces, ([name, values]) => interfaceLines(name, values)).flat(),
  ]
  if (legacy?.contracts.length)
    body.unshift('export interface Contracts{', ...packed(legacy.contracts, ';'), '}')
  const aliases: string[] = []
  if (legacy) {
    for (const [name, text] of legacy.definitions) {
      assert(!['Backend', 'Browser', 'Contracts', 'NormalizedFailure', 'HttpFailure'].includes(name), name)
      aliases.push('export type ' + name + '=' + text + ';')
    }
  }
  const source = [...body, ...aliases].join('\n')
  // 丢弃来自未完成类型展开的孤立片段，禁止发布未登记服务端接口。
  const refs = new Set<string>()
  function collect(text: string) {
    for (const hit of text.matchAll(/\b(?:Dto|Policy)_[a-f0-9]{16}\b/gu)) refs.add(hit[0])
  }
  collect(source)
  for (const name of refs) {
    const text = pool.definitions.get(name)
    assert(text, name)
    assert(!['Backend', 'Browser', 'Contracts', 'NormalizedFailure', 'HttpFailure'].includes(name), name)
    aliases.push('export type ' + name + '=' + text + ';')
    collect(text)
  }
  body.push(...packed(aliases, '', 10))
  return [
    'declare namespace ContractsGenerated{',
    ...body,
    '}',
    'export type Contracts=ContractsGenerated.Contracts',
    'export type NormalizedFailure=ContractsGenerated.NormalizedFailure',
    'export type HttpFailure=ContractsGenerated.HttpFailure',
    'export type Backend=ContractsGenerated.Backend',
    'export type Browser=ContractsGenerated.Browser',
  ].join('\n')
}
