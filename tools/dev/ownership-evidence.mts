import { qualified, validateRegistry, type OwnershipRegistry, type Table } from './ownership-registry.mts'
import { prismaModelBlocks, sqlName, sqlTableNames, stripSqlComments } from './ownership-scan.mts'

export type RoleOwnership = {
  owner: string
  schema: string
  table: string
  model: string
  delegate: string
  role: string
}
export type MigrationEvidence = { file: string; source: string }
export type SchemaEvidence = { schema: string; source: string }
export type MigrationSetEvidence = { schema: string; sources: MigrationEvidence[] }
export type RealTableEvidence = {
  schemas: SchemaEvidence[]
  migrations: MigrationSetEvidence[]
  roles?: readonly RoleOwnership[]
}

type ModelEvidence = { name: string; delegate: string; schema: string; table: string }
type TableGrant = { role: string; privileges: Set<string> }

const dml = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const

function fail(message: string): never {
  throw new Error('数据所有权' + message)
}

function registrySignature(row: Table): string {
  return [row.owner, row.schema ?? 'public', row.table, row.model, row.role].join('|')
}

function roleSignature(row: RoleOwnership): string {
  return [row.owner, row.schema, row.table, row.delegate, row.role].join('|')
}

function checkRoles(registry: OwnershipRegistry, roles: readonly RoleOwnership[]): void {
  for (const entry of roles) {
    const derived = entry.model.charAt(0).toLowerCase() + entry.model.slice(1)
    if (derived !== entry.delegate) {
      fail('roles.mts 模型与访问名不一致 ' + entry.schema + '.' + entry.table)
    }
  }
  const expected = registry.tables.map(registrySignature).sort()
  const actual = roles.map(roleSignature).sort()
  const missing = expected.filter((value) => !actual.includes(value))
  const extra = actual.filter((value) => !expected.includes(value))
  if (missing.length > 0 || extra.length > 0) {
    fail(
      '与 roles.mts OWNERSHIP 不一致' +
        (missing.length > 0 ? ' 缺少 ' + missing.join(', ') : '') +
        (extra.length > 0 ? ' 多余 ' + extra.join(', ') : ''),
    )
  }
}

function parsePrismaModels(source: string): ModelEvidence[] {
  return prismaModelBlocks(source).map(({ name, body }) => {
    const table = /@@map\s*\(\s*"([^"]+)"\s*\)/u.exec(body)?.[1] ?? name
    const schema = /@@schema\s*\(\s*"([^"]+)"\s*\)/u.exec(body)?.[1] ?? 'public'
    return { name, delegate: name.charAt(0).toLowerCase() + name.slice(1), schema, table }
  })
}

function checkOneSchema(
  registry: OwnershipRegistry,
  schema: string,
  source: string,
  seen: Set<string>,
): void {
  for (const model of parsePrismaModels(source)) {
    if (model.schema !== schema) {
      fail(`Prisma schema ${schema} 中的模型 ${model.name} 声明为 ${model.schema}`)
    }
    const key = qualified(model)
    const row = registry.tables.find((entry) => qualified(entry) === key && entry.model === model.delegate)
    if (!row) fail('未登记的 Prisma 模型 ' + key + ' (' + model.delegate + ')')
    if (seen.has(key)) fail('重复的 Prisma 模型 ' + key)
    seen.add(key)
  }
  for (const row of registry.tables) {
    if ((row.schema ?? 'public') === schema && !seen.has(qualified(row))) {
      fail('登记表缺少 Prisma 模型 ' + qualified(row))
    }
  }
}

function checkPrismaSchemas(registry: OwnershipRegistry, schemas: SchemaEvidence[]): void {
  const seen = new Set<string>()
  for (const { schema, source } of schemas) checkOneSchema(registry, schema, source, seen)
  for (const row of registry.tables) {
    if (!seen.has(qualified(row))) fail('登记表未被 Prisma schema 覆盖 ' + qualified(row))
  }
}

function checkReferencedTables(source: string, schema: string, allRows: Table[], dropped: Set<string>): void {
  for (const name of sqlTableNames(source)) {
    if (dropped.has(name)) continue
    const row = allRows.find((entry) => qualified(entry) === name)
    if (!row) fail(`中央迁移 ${schema} 引用未登记表 ${name}`)
    if ((row.schema ?? 'public') !== schema) fail(`中央迁移 ${schema} 跨域引用 ${name}`)
  }
}

function parseQualified(raw: string): string {
  const match = /^\s*("[^"]+"|[A-Za-z_]\w*)\s*\.\s*("[^"]+"|[A-Za-z_]\w*)\s*$/u.exec(raw)
  if (!match) fail('中央迁移表名无效 ' + raw)
  return sqlName(match[1]!) + '.' + sqlName(match[2]!)
}

function collectDroppedTables(sources: MigrationEvidence[], schema: string): Set<string> {
  const dropped = new Set<string>()
  const pattern =
    /\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?((?:"[^"]+"|[A-Za-z_]\w*)\s*\.\s*(?:"[^"]+"|[A-Za-z_]\w*))/giu
  for (const { source } of sources) {
    for (const match of source.matchAll(pattern)) {
      const name = parseQualified(match[1]!)
      if ((name.split('.')[0] ?? '') === schema) dropped.add(name)
    }
  }
  return dropped
}

function collectCreatedTables(
  sources: MigrationEvidence[],
  schema: string,
  allRows: Table[],
  dropped: Set<string>,
): Set<string> {
  const created = new Set<string>()
  const pattern =
    /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:"[^"]+"|[A-Za-z_]\w*)\s*\.\s*(?:"[^"]+"|[A-Za-z_]\w*))(?=\s|\()/giu
  for (const { source } of sources) {
    for (const match of source.matchAll(pattern)) {
      const name = parseQualified(match[1]!)
      if (dropped.has(name)) continue
      const row = allRows.find((entry) => qualified(entry) === name)
      if (!row) fail(`中央迁移 ${schema} 创建未登记表 ${name}`)
      if ((row.schema ?? 'public') !== schema) fail(`中央迁移 ${schema} 跨域建表 ${name}`)
      created.add(name)
    }
  }
  return created
}

function unquote(raw: string): string {
  return raw.startsWith('"') ? raw.slice(1, -1) : raw
}

function parseGrants(source: string): { tables: string[]; role: string; privileges: Set<string> }[] {
  const grants: { tables: string[]; role: string; privileges: Set<string> }[] = []
  const pattern = /\bGRANT\s+([^;]+?)\s+ON\s+TABLE\s+([^;]+?)\s+TO\s+("[^"]+"|[A-Za-z_]\w*)\s*;/gisu
  for (const match of source.matchAll(pattern)) {
    const privileges = new Set(
      match[1]!
        .split(',')
        .map((part) => part.trim().toUpperCase())
        .filter(Boolean),
    )
    const tables = match[2]!
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map(parseQualified)
    grants.push({ tables, role: unquote(match[3]!.trim()), privileges })
  }
  return grants
}

function validateGrantTarget(
  name: string,
  schema: string,
  allRows: Table[],
  grant: { role: string; privileges: Set<string> },
): void {
  const row = allRows.find((entry) => qualified(entry) === name)
  if (!row) fail(`中央迁移 ${schema} 授权未登记表 ${name}`)
  if ((row.schema ?? 'public') !== schema) fail(`中央迁移 ${schema} 跨域授权 ${name}`)
  if (grant.role !== row.role) fail(`中央迁移授权角色错误 ${name}: ${grant.role}`)
}

function validateGrantPrivileges(name: string, privileges: Set<string>): void {
  const allowed: readonly string[] =
    name === 'business.generation_history_events'
      ? ['SELECT', 'INSERT']
      : [
            'business.generation_history',
            'business.asset_catalog_entries',
            'business.asset_catalog_publications',
            'business.canvas_node_orders',
          ].includes(name)
        ? ['SELECT', 'INSERT', 'UPDATE']
        : dml
  const extra = [...privileges].filter((privilege) => !allowed.includes(privilege))
  if (extra.length > 0) fail(`中央迁移授权超出最小 DML 权限 ${name}: ${extra.join(', ')}`)
  if (!allowed.every((privilege) => privileges.has(privilege))) {
    fail(`中央迁移授权权限不完整 ${name}`)
  }
}

function applyGrant(
  name: string,
  schema: string,
  allRows: Table[],
  grant: { role: string; privileges: Set<string> },
  byTable: Map<string, TableGrant>,
): void {
  validateGrantTarget(name, schema, allRows, grant)
  validateGrantPrivileges(name, grant.privileges)
  const previous = byTable.get(name)
  if (previous && previous.role !== grant.role) fail(`中央迁移授权角色冲突 ${name}`)
  byTable.set(name, {
    role: grant.role,
    privileges: new Set([...(previous?.privileges ?? []), ...grant.privileges]),
  })
}

function collectGrants(
  sources: MigrationEvidence[],
  schema: string,
  allRows: Table[],
  dropped: Set<string>,
): Map<string, TableGrant> {
  const byTable = new Map<string, TableGrant>()
  for (const { source } of sources) {
    for (const grant of parseGrants(source)) {
      for (const name of grant.tables) {
        if (dropped.has(name)) continue
        applyGrant(name, schema, allRows, grant, byTable)
      }
    }
  }
  return byTable
}

function checkDomainMigrations(
  schema: string,
  sources: MigrationEvidence[],
  rows: Table[],
  allRows: Table[],
): void {
  for (const source of sources) {
    if (!source.file.startsWith(`infrastructure/database/prisma/${schema}/migrations/`)) {
      fail(`中央迁移路径与 schema 不一致 ${source.file}`)
    }
  }
  const clean = sources.map((entry) => ({ ...entry, source: stripSqlComments(entry.source) }))
  const dropped = collectDroppedTables(clean, schema)
  const created = collectCreatedTables(clean, schema, allRows, dropped)
  const grants = collectGrants(clean, schema, allRows, dropped)
  for (const { source } of clean) checkReferencedTables(source, schema, allRows, dropped)
  for (const row of rows) {
    const name = qualified(row)
    if (!created.has(name)) fail('中央迁移未创建登记表 ' + name)
    if (!grants.has(name)) fail('中央迁移缺少授权 ' + name)
  }
}

function checkMigrations(registry: OwnershipRegistry, migrations: MigrationSetEvidence[]): void {
  const covered = new Set<string>()
  for (const { schema, sources } of migrations) {
    covered.add(schema)
    const rows = registry.tables.filter((row) => (row.schema ?? 'public') === schema)
    checkDomainMigrations(schema, sources, rows, registry.tables)
  }
  for (const row of registry.tables) {
    const schema = row.schema ?? 'public'
    if (!covered.has(schema)) fail('缺少迁移证据 schema ' + schema)
  }
}

export function validateRealTableRegistry(registry: OwnershipRegistry, evidence: RealTableEvidence): void {
  validateRegistry(registry)
  if (evidence.roles) checkRoles(registry, evidence.roles)
  checkPrismaSchemas(registry, evidence.schemas)
  checkMigrations(registry, evidence.migrations)
}
