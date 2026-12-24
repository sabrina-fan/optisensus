import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'

type Table = { schema?: string; owner: string; table: string; model: string; role: string }
const identifier = /^[a-z_][a-z0-9_]{0,62}$/
const moduleRoot = /^(?:modules\/(?:infinite-canvas|cy-studio|jimeng)\/[a-z0-9-]+|platform\/[a-z0-9-]+)$/
function validate(rows: Table[]) {
  assert(Array.isArray(rows), '数据所有权登记必须是数组')
  const roles = new Map<string, string>(),
    tables = new Set<string>(),
    models = new Set<string>()
  for (const { owner, table, model, role, schema = 'public' } of rows) {
    assert(
      [owner, table, model, role].every((x) => typeof x === 'string'),
      '数据所有权字段不完整',
    )
    assert(
      typeof schema === 'string' &&
        identifier.test(schema) &&
        moduleRoot.test(owner) &&
        /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(table) &&
        identifier.test(role) &&
        /^[a-z][a-zA-Z0-9]*$/.test(model),
      '数据所有权标识无效',
    )
    assert(!tables.has(schema + '.' + table) && !models.has(model), '数据所有权重复 ' + table)
    assert(!roles.has(role) || roles.get(role) === owner, '数据所有权角色冲突 ' + role)
    roles.set(role, owner)
    tables.add(schema + '.' + table)
    models.add(model)
  }
}

// 用于临时数据库验证。角色、表须预先建立，运行账号不持有表所有权。
export function permissions(rows: Table[]) {
  validate(rows)
  const roles = [...new Set(rows.map((r) => '"' + r.role + '"'))].join(', ')
  return rows
    .map(
      ({ table, role, schema = 'public' }) =>
        'REVOKE ALL ON TABLE "' +
        schema +
        '"."' +
        table +
        '" FROM PUBLIC, ' +
        roles +
        ';\n' +
        'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "' +
        schema +
        '"."' +
        table +
        '" TO "' +
        role +
        '";',
    )
    .join('\n')
}

const sql =
  /\b(?:insert\s+into|update|delete\s+from|join|truncate(?:\s+table)?|(?:create|alter|drop)\s+table|references|from(?=\s+"?[\w]+))\s+(?:(?:if\s+(?:not\s+)?exists|only)\s+)?("[^"]+"|\w+)(?:\s*\.\s*("[^"]+"|\w+))?/gi
const prisma =
  /\b(?:prisma|db|tx|client)\s*\??\.\s*(\w+)\s*\??\.\s*(?:find\w*|create\w*|update\w*|upsert|delete\w*|count|aggregate|groupBy)\s*\(/g
function qualified(r: Table) {
  return (r.schema ?? 'public') + '.' + r.table
}
function sqlName(raw: string) {
  return raw.startsWith('"') ? raw.slice(1, -1) : raw.toLowerCase()
}
function tableNames(source: string) {
  const names = new Set<string>()
  for (const m of source.matchAll(sql)) {
    const schema = m[2] ? sqlName(m[1]!) : 'public'
    names.add(schema + '.' + sqlName(m[2] ?? m[1]!))
  }
  return names
}

function checkSchema(source: string, allowed: Table[], fail: (name: string) => Error) {
  for (const m of source.matchAll(/\bmodel\s+(\w+)\s*\{([^}]*)\}/g)) {
    const name = m[1]!
    const model = name[0]!.toLowerCase() + name.slice(1)
    const table = /@@map\s*\(\s*"([^"]+)"\s*\)/.exec(m[2]!)?.[1] ?? name
    const schema = /@@schema\s*\(\s*"([^"]+)"\s*\)/.exec(m[2]!)?.[1] ?? 'public'
    if (!allowed.some((r) => r.model === model && qualified(r) === schema + '.' + table)) throw fail(name)
  }
}

export function checkAccess(file: string, source: string, rows: Table[]) {
  const migrations = /^(?:prisma\/.*\.prisma|(?:prisma\/)?migrations\/.*\.sql)$/.test(file)
  const allowed = rows.filter((r) => migrations || file.startsWith(r.owner + '/'))
  const fail = (name: string) => new Error('数据所有权违规 ' + file + ' 无权访问或尚未登记 ' + name)
  if (file.endsWith('.prisma')) return checkSchema(source, allowed, fail)
  for (const hit of source.matchAll(prisma)) {
    if (!allowed.some((r) => r.model === hit[1])) throw fail(hit[1]!)
  }
  // 只在包含 SQL 语句的源码中匹配 FROM，避免把普通 JS 导入识别为表。
  if (
    !file.endsWith('.sql') &&
    !/\b(select|insert\s+into|update\s+[\w".]+(?:\s+(?:as\s+)?\w+)?\s+set|delete\s+from|truncate|(?:create|alter|drop)\s+table)\b/i.test(
      source,
    )
  )
    return
  const body = file.endsWith('.sql')
    ? source
    : source.replace(/^\s*(?:import|export)\s+[^;\n]*?\s+from\s+['"][^'"\n]+['"];?/gm, '')
  for (const name of tableNames(body)) {
    if (!allowed.some((r) => qualified(r) === name)) throw fail(name)
  }
}

export function checkOwnership(files: string[]) {
  const rows = JSON.parse(readFileSync('tools/dev/ownership.json', 'utf8')) as Table[]
  validate(rows)
  for (const file of files) {
    if (
      !/^(apps|modules|platform|engines|packages|prisma|migrations|devices)\//.test(file) ||
      !/\.(?:sql|prisma|py|[cm]?[jt]sx?)$/.test(file)
    )
      continue
    assert.equal(realpathSync(file), resolve(file))
    checkAccess(file, readFileSync(file, 'utf8'), rows)
  }
}
