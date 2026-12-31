import { SymbolFlags, type Checker, type Type } from 'typescript/unstable/sync'
import { member, concrete, type Shapes } from './api-types-shapes.mts'
import type { Client } from './api-types-clients.mts'
import type { Evidence } from './api-types-inspect.mts'

function direct(checker: Checker, type: Type) {
  if (!type.isUnionType()) return undefined
  const ok = type.getTypes().filter((t) => {
    const flag = member(checker, t, 'ok')
    return flag?.isBooleanLiteralType() && flag.value === true
  })
  if (ok.length === 1 && ok[0]) return member(checker, ok[0], 'data') ?? member(checker, ok[0], 'value')
  return undefined
}

function outputs(checker: Checker, type: Type) {
  const candidates = [{ type, key: '$' }]
  if (!type.isObjectType() || checker.isArrayType(type)) return candidates
  for (const prop of checker.getPropertiesOfType(type)) {
    const child = checker.getTypeOfSymbol(prop)
    if (child && prop.name !== 'status') candidates.push({ type: child, key: prop.name })
  }
  return candidates
}

function name(checker: Checker, type: Type) {
  const text = checker.typeToString(type)
  return text.length > 70 ? text.slice(0, 67) + '...' : text
}

function properties(checker: Checker, type: Type) {
  try {
    return type.isObjectType() && !checker.isArrayType(type) ? checker.getPropertiesOfType(type) : []
  } catch {
    return []
  }
}

function objectDiff(checker: Checker, source: Type, target: Type, depth: number) {
  const from = new Map(properties(checker, source).map((p) => [p.name, p]))
  const to = new Map(properties(checker, target).map((p) => [p.name, p]))
  const issues: string[] = []
  for (const [key, prop] of to) {
    const other = from.get(key)
    if (!other) {
      if (!(prop.flags & SymbolFlags.Optional)) issues.push('缺少必填字段 ' + key)
      continue
    }
    const a = checker.getTypeOfSymbol(other)
    const b = checker.getTypeOfSymbol(prop)
    if (a && b) issues.push(...typeDiff(checker, a, b, depth + 1, key))
  }
  return issues
}

function fallback(checker: Checker, source: Type, target: Type, path: string, depth: number) {
  return (
    (path ? path + ': ' : '') +
    (depth >= 3 ? '' : '结构 ') +
    name(checker, source) +
    ' 不能赋给 ' +
    name(checker, target)
  )
}

function unionDiff(checker: Checker, source: Type, target: Type, depth: number, path: string) {
  if (!source.isUnionType()) return undefined
  return source
    .getTypes()
    .flatMap((t) => typeDiff(checker, t, target, depth, path))
    .slice(0, 4)
}

function arrayDiff(checker: Checker, source: Type, target: Type, depth: number, path: string) {
  if (!source.isTypeReference() || !target.isTypeReference()) return undefined
  if (!checker.isArrayType(source) || !checker.isArrayType(target)) return undefined
  const a = checker.getTypeArguments(source)[0]
  const b = checker.getTypeArguments(target)[0]
  if (a && b) return typeDiff(checker, a, b, depth + 1, path + '[]')
  return undefined
}

function typeDiff(checker: Checker, source: Type, target: Type, depth = 0, path = ''): string[] {
  if (checker.isTypeAssignableTo(source, target)) return []
  if (depth >= 3) return [fallback(checker, source, target, path, depth)]
  const union = unionDiff(checker, source, target, depth, path)
  if (union) return union
  const array = arrayDiff(checker, source, target, depth, path)
  if (array) return array
  const diffs = objectDiff(checker, source, target, depth)
  if (diffs.length) return diffs.map((d) => (path ? path + '.' + d : d))
  return [fallback(checker, source, target, path, depth)]
}

type Candidate = { type: Type; key: string }
type Result = {
  pair?: { from: string; to: string; source: string; target: string; reverse: boolean }
  issue?: { from: string; to: string; differences: string[] }
}
function compare(checker: Checker, pool: Shapes, source: Candidate, target: Candidate): Result {
  const from = source.key
  const to = target.key
  if (!concrete(source.type) || !concrete(target.type))
    return { issue: { from, to, differences: ['存在 any/unknown/never 或类型参数'] } }
  if (checker.isTypeAssignableTo(source.type, target.type)) {
    const a = pool.strict(source.type).text
    const b = pool.strict(target.type).text
    if (!a || !b) return { issue: { from, to, differences: ['类型无法完整展开'] } }
    return {
      pair: { from, to, source: a, target: b, reverse: checker.isTypeAssignableTo(target.type, source.type) },
    }
  }
  return { issue: { from, to, differences: typeDiff(checker, source.type, target.type) } }
}

function choose(results: Result[]) {
  const pairs = results.flatMap((r) => (r.pair ? [r.pair] : []))
  if (pairs.length === 1) return { pair: pairs[0] }
  const issues = results.flatMap((r) => (r.issue ? [r.issue] : []))
  issues.sort((a, b) => a.differences.length - b.differences.length)
  return issues[0] ? { issue: issues[0] } : {}
}

function resultPair(checker: Checker, pool: Shapes, client: Client, reply: Evidence) {
  const inner = direct(checker, client.result)
  const result = inner ?? client.result
  const key = inner ? 'ok.data' : 'result'
  if (!checker.getPropertiesOfType(result).length && !checker.isArrayType(result))
    return { issue: { from: key, to: reply.label, differences: ['客户端结果不是可比较的对象或数组'] } }
  const candidates = outputs(checker, reply.type).filter(
    (candidate) => !checker.isArrayType(result) || checker.isArrayType(candidate.type),
  )
  if (!candidates.length)
    return { issue: { from: key, to: reply.label, differences: ['服务端成功体无对应数组字段'] } }
  return choose(candidates.map((candidate) => compare(checker, pool, candidate, { type: result, key })))
}

export function compareTypes(
  checker: Checker,
  pool: Shapes,
  client: Client,
  server: { success: Evidence[]; parsed: Evidence[] },
  sent: { label: string; type: Type }[],
) {
  const responses = server.success.map((r) => resultPair(checker, pool, client, r))
  const requests = server.parsed.map((e) =>
    sent.length
      ? choose(
          sent.map((arg) =>
            compare(checker, pool, { type: arg.type, key: arg.label }, { type: e.type, key: e.label }),
          ),
        )
      : { issue: { from: 'request', to: e.label, differences: ['客户端未定位序列化请求体'] } },
  )
  return {
    requests: requests.flatMap((r) => (r.pair ? [r.pair] : [])),
    responses: responses.flatMap((r) => (r.pair ? [r.pair] : [])),
    requestIssue:
      requests.find((r) => r.issue)?.issue ??
      (sent.length && !server.parsed.length
        ? { from: 'request', to: 'parsed', differences: ['服务端未定位具名解析 DTO'] }
        : undefined),
    responseIssue:
      responses.find((r) => r.issue)?.issue ??
      (!server.success.length
        ? { from: 'result', to: 'success', differences: ['服务端未定位静态成功响应'] }
        : undefined),
  }
}
