import { SymbolFlags, TypeFlags, type Checker, type Type } from 'typescript/unstable/sync'
import { schema } from './api-types-schema.mts'

export function member(checker: Checker, type: Type, key: string) {
  const symbol = checker.getPropertyOfType(type, key)
  return symbol && checker.getTypeOfSymbol(symbol)
}

// 解析器的失败对象不是请求。只沿可判定的 ok:true 分支读取 DTO。
export function parsedValue(checker: Checker, type: Type) {
  if (!type.isUnionType()) return type
  for (const branch of type.getTypes()) {
    const flag = member(checker, branch, 'ok')
    if (flag?.isBooleanLiteralType() && flag.value === true) return member(checker, branch, 'value') ?? type
  }
  return type
}

export type Shape = { text?: string; gaps: string[] }
export type Shapes = ReturnType<typeof shapes>
export function shapes(checker: Checker) {
  const definitions = new Map<string, string>()
  const print = schema(checker, definitions, true)
  const cache = new Map<number, Shape>()
  function strict(type: Type): Shape {
    const saved = cache.get(type.id)
    if (saved) return saved
    try {
      const shape = { text: print(type), gaps: [] }
      cache.set(type.id, shape)
      return shape
    } catch (error) {
      const shape = { gaps: [error instanceof Error ? error.message : String(error)] }
      cache.set(type.id, shape)
      return shape
    }
  }
  // 部分投影单独发布，绝不把丢失字段的结构作为完整返回值。
  function select(type: Type, depth = 0): Shape {
    const shape = strict(type)
    if (shape.text || depth >= 4) return shape
    if (type.isTypeReference() && checker.isArrayType(type)) {
      const element = checker.getTypeArguments(type)[0]
      if (!element) return shape
      const nested = select(element, depth + 1)
      return nested.text ? { text: 'Array<' + nested.text + '>', gaps: nested.gaps } : shape
    }
    if (!projectable(checker, type)) return shape
    return fields(checker, type, (t) => select(t, depth + 1)) ?? shape
  }
  return { strict, select, definitions }
}

function projectable(checker: Checker, type: Type) {
  if (!type.isObjectType() || checker.getIndexInfosOfType(type).length || checker.isTupleType(type))
    return false
  const sym = type.getSymbol()
  return (
    !sym ||
    !(sym.flags & (SymbolFlags.Class | SymbolFlags.Interface)) ||
    !sym.declarations.some((d) => d.path.includes('lib.dom.'))
  )
}

function fields(checker: Checker, type: Type, select: (t: Type) => Shape) {
  const parts: string[] = []
  const gaps: string[] = []
  for (const prop of checker.getPropertiesOfType(type)) {
    const value = checker.getTypeOfSymbol(prop)
    if (!value) {
      gaps.push(prop.name)
      continue
    }
    const child = select(value)
    gaps.push(...child.gaps.map((gap) => prop.name + '.' + gap))
    if (child.text)
      parts.push(
        JSON.stringify(prop.name) + (prop.flags & SymbolFlags.Optional ? '?' : '') + ':' + child.text,
      )
  }
  if (parts.length && gaps.length) return { text: '{' + parts.join(';') + '}', gaps }
  return undefined
}

export function concrete(type: Type) {
  return !(type.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never | TypeFlags.TypeParameter))
}
