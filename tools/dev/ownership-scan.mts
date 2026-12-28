import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  matchesPattern,
  qualified,
  validateRegistry,
  type AccessBoundaries,
  type AccessOptions,
  type Table,
} from './ownership-registry.mts'

const prismaMethod =
  'find(?:Many|First(?:OrThrow)?|Unique(?:OrThrow)?)|create(?:Many(?:AndReturn)?)?|update(?:Many(?:AndReturn)?)?|upsert|delete(?:Many)?|count|aggregate|groupBy'
const chain = '[A-Za-z_$][\\w$]*(?:\\s*(?:\\?\\.|\\.)\\s*[A-Za-z_$][\\w$]*)*'
const prismaAccess = new RegExp(
  `\\b(${chain})\\s*(?:\\?\\.|\\.)\\s*([A-Za-z_$][\\w$]*)\\s*(?:\\?\\.|\\.)\\s*(?:${prismaMethod})\\s*\\(`,
  'g',
)
const bracketCall = new RegExp(
  `\\b(${chain})\\s*(?:\\?\\.)?\\s*\\[\\s*(['"])([A-Za-z_$][\\w$]*)\\2\\s*\\]\\s*(?:\\?\\.|\\.)\\s*(?:${prismaMethod})\\s*\\(`,
  'g',
)
const computedBracket = new RegExp(
  `\\b(${chain})\\s*(?:\\?\\.)?\\s*\\[[^\\]\\n]+\\]\\s*(?:\\?\\.|\\.)\\s*(?:${prismaMethod})\\s*\\(`,
  'g',
)
const destructure = new RegExp(`\\b(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*(?:await\\s+)?(${chain})`, 'g')
const templateLiteral = /`(?:\\[\s\S]|[^`\\])*`/g
const dynamicSql =
  /\b(?:select|insert\s+into|delete\s+from|truncate(?:\s+table)?|(?:create|alter|drop)\s+table|update\s+[\w".]+(?:\s+(?:as\s+)?\w+)?\s+set)\b/i
const unsafeRaw = /\$(?:queryRawUnsafe|executeRawUnsafe)\s*\(/
// 限定 SQL 关键字边界，避免把 input.update 等成员名与下一行标识符当成表访问。
const sql =
  /(?<!\.)\b(?:insert\s+into|update|delete\s+from|join|truncate(?:\s+table)?|(?:create|alter|drop)\s+table|references|from(?=\s+"?[\w]+))\s+(?:(?:if\s+(?:not\s+)?exists|only)\s+)?(?!cascade\b|restrict\b|set\s+null\b|set\s+default\b|no\s+action\b)("[^"]+"|\w+)(?:\s*\.\s*("[^"]+"|\w+))?/gi
const sqlGate =
  /\b(select|insert\s+into|update\s+[\w".]+(?:\s+(?:as\s+)?\w+)?\s+set|delete\s+from|truncate|(?:create|alter|drop)\s+table)\b/i

export function sqlName(raw: string): string {
  return raw.startsWith('"') ? raw.slice(1, -1) : raw.toLowerCase()
}

export function stripSqlComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//gu, ' ').replace(/--[^\n]*/gu, ' ')
}

// 仅移除完整函数撤权语句的角色子句，保留函数体和其他语句中的 FROM。
const revokeFunctionRoles =
  /((?:^|;)\s*revoke\s+(?:all(?:\s+privileges)?|execute)\s+on\s+function\s+(?:\w+\.)?\w+\([\w\s.,]*\))\s+from\s+\w+(?:\s*,\s*\w+)*(?=\s*(?:;|$))/giu

// 把触发器事件头转换为目标表访问，后续表名、WHEN 子查询和函数体仍由同一规则检查。
const triggerName = /(?:"(?:[^"]|"")+"|\w+)/u.source
const triggerColumns = `\\s+of\\s+${triggerName}(?:\\s*,\\s*${triggerName})*`
const triggerEvent = `(?:insert|update(?:${triggerColumns})?|delete|truncate)`
const triggerEvents = new RegExp(
  `\\bcreate\\s+(?:or\\s+replace\\s+)?(?:constraint\\s+)?trigger\\s+${triggerName}\\s+` +
    `(?:before|after|instead\\s+of)\\s+${triggerEvent}(?:\\s+or\\s+${triggerEvent})*\\s+on\\s+`,
  'giu',
)
const rowComparison = /\bis\s+(?:not\s+)?distinct\s+from(?=\s+(?:old|new)\s*\.)/giu

export function sqlTableNames(source: string): Set<string> {
  const names = new Set<string>()
  const statements = source
    .replace(revokeFunctionRoles, '$1')
    .replace(triggerEvents, 'UPDATE ')
    .replace(rowComparison, '<>')
  for (const match of statements.matchAll(sql)) {
    const schema = match[2] ? sqlName(match[1]!) : 'public'
    names.add(schema + '.' + sqlName(match[2] ?? match[1]!))
  }
  return names
}

function clientLike(receiver: string): boolean {
  const last =
    receiver
      .split('.')
      .map((part) => part.trim())
      .at(-1) ?? receiver
  return /^(?:[A-Za-z_$][\w$]*)?[Cc]lient$|^(?:prisma|database|db|tx|transaction)$/iu.test(last)
}

function centralAccess(file: string): { kind: 'schema' | 'migration'; domain?: string } | undefined {
  if (/^prisma\/.*\.prisma$/u.test(file)) return { kind: 'schema' }
  if (/^(?:prisma\/)?migrations\/.*\.sql$/u.test(file)) return { kind: 'migration' }
  const schema = /^infrastructure\/database\/prisma\/([a-z0-9-]+)\/schema\.prisma$/u.exec(file)
  if (schema) return { kind: 'schema', domain: schema[1]! }
  const migration = /^infrastructure\/database\/prisma\/([a-z0-9-]+)\/migrations\/.+\.sql$/u.exec(file)
  if (migration) return { kind: 'migration', domain: migration[1]! }
  return undefined
}

function insideBoundary(file: string, boundaries?: AccessBoundaries): boolean {
  if (!boundaries) return false
  return [...(boundaries.admin ?? []), ...(boundaries.test ?? [])].some((pattern) =>
    matchesPattern(file, pattern),
  )
}

function allowedFor(file: string, rows: Table[], options: AccessOptions): Table[] {
  if (!options.sources) return rows.filter((row) => file.startsWith(row.owner + '/'))
  return rows.filter((row) =>
    (options.sources?.[row.owner] ?? []).some((pattern) => matchesPattern(file, pattern)),
  )
}

function checkSchema(source: string, allowed: Table[], fail: (name: string) => Error): void {
  for (const match of source.matchAll(/\bmodel\s+(\w+)\s*\{([^}]*)\}/gu)) {
    const name = match[1]!
    const model = name.charAt(0).toLowerCase() + name.slice(1)
    const table = /@@map\s*\(\s*"([^"]+)"\s*\)/u.exec(match[2]!)?.[1] ?? name
    const schema = /@@schema\s*\(\s*"([^"]+)"\s*\)/u.exec(match[2]!)?.[1] ?? 'public'
    if (!allowed.some((row) => row.model === model && qualified(row) === schema + '.' + table)) {
      throw fail(name)
    }
  }
}

function destructuredKeys(body: string): string[] {
  return body
    .split(',')
    .map(
      (part) =>
        part
          .trim()
          .replace(/^\.\.\./u, '')
          .split(/[:=]/u)[0]
          ?.trim() ?? '',
    )
    .filter(Boolean)
}

function blockDynamicSql(source: string, reject: (detail: string) => never): void {
  for (const match of source.matchAll(templateLiteral)) {
    if (match[0].includes('${') && dynamicSql.test(match[0])) reject('不允许动态 SQL')
  }
  if (unsafeRaw.test(source)) reject('不允许未转义的原始 SQL')
}

function blockBrackets(source: string, known: Set<string>, reject: (detail: string) => never): void {
  for (const match of source.matchAll(bracketCall)) {
    const receiver = match[1]!
    const key = match[3]!
    if (known.has(key) || clientLike(receiver)) reject('不能通过中括号访问模型 ' + key)
  }
  for (const match of source.matchAll(computedBracket)) {
    if (clientLike(match[1]!)) reject('不能通过动态中括号访问模型')
  }
}

function blockDestructure(source: string, known: Set<string>, reject: (detail: string) => never): void {
  for (const match of source.matchAll(destructure)) {
    if (!clientLike(match[2]!)) continue
    const key = destructuredKeys(match[1]!).find((name) => known.has(name))
    if (key) reject('不能解构模型委托 ' + key)
  }
}

function blockAccess(file: string, source: string, rows: Table[]): void {
  const known = new Set(rows.map((row) => row.model))
  const reject = (detail: string): never => {
    throw new Error('数据所有权违规 ' + file + ' ' + detail)
  }
  blockDynamicSql(source, reject)
  blockBrackets(source, known, reject)
  blockDestructure(source, known, reject)
}

function checkPrisma(source: string, rows: Table[], allowed: Table[], fail: (name: string) => Error): void {
  const known = new Set(rows.map((row) => row.model))
  for (const match of source.matchAll(prismaAccess)) {
    const receiver = match[1]!
    const delegate = match[2]!
    if (known.has(delegate)) {
      if (!allowed.some((row) => row.model === delegate)) throw fail(delegate)
      continue
    }
    if (clientLike(receiver)) throw fail(delegate)
  }
}

function checkSql(source: string, allowed: Table[], file: string, fail: (name: string) => Error): void {
  if (!file.endsWith('.sql') && !sqlGate.test(source)) return
  const body = file.endsWith('.sql')
    ? stripSqlComments(source)
    : source.replace(/^\s*(?:import|export)\s+[^;\n]*?\s+from\s+['"][^'"\n]+['"];?/gmu, '')
  for (const name of sqlTableNames(body)) {
    if (!allowed.some((row) => qualified(row) === name)) throw fail(name)
  }
}

export function checkAccess(file: string, source: string, rows: Table[], options: AccessOptions = {}): void {
  if (insideBoundary(file, options.boundaries)) return
  const central = centralAccess(file)
  const allowed = central
    ? central.domain
      ? rows.filter((row) => (row.schema ?? 'public') === central.domain)
      : rows
    : allowedFor(file, rows, options)
  const fail = (name: string) => new Error('数据所有权违规 ' + file + ' 无权访问或尚未登记 ' + name)
  if (file.endsWith('.prisma')) return checkSchema(source, allowed, fail)
  if (!file.endsWith('.sql')) blockAccess(file, source, rows)
  else return checkSql(source, allowed, file, fail)
  checkPrisma(source, rows, allowed, fail)
  checkSql(source, allowed, file, fail)
}

export function checkOwnership(files: string[]): void {
  const registry = validateRegistry(JSON.parse(readFileSync('tools/dev/ownership.json', 'utf8')))
  const options: AccessOptions = {
    sources: registry.sources,
    ...(registry.boundaries ? { boundaries: registry.boundaries } : {}),
  }
  for (const file of files) {
    if (
      !/^(?:apps|modules|platform|engines|packages|prisma|migrations|devices|infrastructure\/database)\//u.test(
        file,
      ) ||
      file.startsWith('infrastructure/database/generated/') ||
      !/\.(?:sql|prisma|py|[cm]?[jt]sx?)$/u.test(file)
    ) {
      continue
    }
    assert.equal(realpathSync(file), resolve(file))
    checkAccess(file, readFileSync(file, 'utf8'), registry.tables, options)
  }
}
