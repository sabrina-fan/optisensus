import assert from 'node:assert/strict'

export type Table = { schema?: string; owner: string; table: string; model: string; role: string }
export type AccessBoundaries = { admin?: readonly string[]; test?: readonly string[] }
export type OwnershipRegistry = {
  tables: Table[]
  sources: Record<string, string[]>
  testTables?: Record<string, string[]>
  boundaries?: AccessBoundaries
}
export type AccessOptions = {
  sources?: Record<string, readonly string[]>
  testTables?: Record<string, readonly string[]>
  boundaries?: AccessBoundaries
  droppedTables?: ReadonlySet<string>
}

const identifier = /^[a-z_][a-z0-9_]{0,62}$/
const moduleRoot = /^(?:modules\/(?:infinite-canvas|cy-studio|jimeng)\/[a-z0-9-]+|platform\/[a-z0-9-]+)$/
const modelName = /^[a-z][a-zA-Z0-9]*$/
const tableName = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/
const pathPattern = /^[A-Za-z0-9._@+-]+(?:\/[A-Za-z0-9._@+-]+)*\/?$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function qualified(row: Pick<Table, 'schema' | 'table'>): string {
  return (row.schema ?? 'public') + '.' + row.table
}

export function patternsOverlap(a: string, b: string): boolean {
  return a === b || (a.endsWith('/') && b.startsWith(a)) || (b.endsWith('/') && a.startsWith(b))
}

export function matchesPattern(file: string, pattern: string): boolean {
  return file === pattern || (pattern.endsWith('/') && file.startsWith(pattern))
}

function parseRow(raw: unknown): Table {
  if (!isRecord(raw)) throw new Error('数据所有权登记项必须是对象')
  const values = [raw.schema ?? 'public', raw.owner, raw.table, raw.model, raw.role]
  if (!values.every((value) => typeof value === 'string')) {
    throw new Error('数据所有权字段不完整')
  }
  const fields = values as [string, string, string, string, string]
  const patterns = [identifier, moduleRoot, tableName, modelName, identifier]
  if (!patterns.every((pattern, index) => pattern.test(fields[index]!))) {
    throw new Error('数据所有权标识无效')
  }
  const [schema, owner, table, model, role] = fields
  return { schema, owner, table, model, role }
}

export function validate(rows: unknown): void {
  assert(Array.isArray(rows), '数据所有权登记必须是数组')
  const roles = new Map<string, string>()
  const tables = new Set<string>()
  const models = new Set<string>()
  for (const raw of rows) {
    const row = parseRow(raw)
    const tableKey = qualified(row)
    const modelKey = (row.schema ?? 'public') + '.' + row.model
    if (tables.has(tableKey) || models.has(modelKey)) throw new Error('数据所有权重复 ' + row.table)
    if (roles.has(row.role) && roles.get(row.role) !== row.owner) {
      throw new Error('数据所有权角色冲突 ' + row.role)
    }
    roles.set(row.role, row.owner)
    tables.add(tableKey)
    models.add(modelKey)
  }
}

function validatePathList(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error('数据所有权' + label + '必须是数组')
  for (const path of value) {
    if (typeof path !== 'string' || !pathPattern.test(path) || /(?:^|\/)\.\.?(?:\/|$)/.test(path)) {
      throw new Error('数据所有权' + label + '路径无效 ' + String(path))
    }
  }
  return value as string[]
}

function validateSources(value: unknown, owners: Set<string>): Record<string, string[]> {
  if (!isRecord(value)) throw new Error('数据所有权源码映射必须是对象')
  for (const owner of Object.keys(value)) {
    if (!owners.has(owner)) throw new Error('数据所有权源码映射包含未登记 owner ' + owner)
  }
  const result: Record<string, string[]> = {}
  const seen: string[] = []
  for (const owner of owners) {
    const list = validatePathList(value[owner], '源码映射 ' + owner + ' ')
    if (list.length === 0) throw new Error('数据所有权源码映射不能为空 ' + owner)
    for (const pattern of list) {
      if (seen.some((other) => patternsOverlap(other, pattern))) {
        throw new Error('数据所有权源码映射重复或重叠 ' + pattern)
      }
      seen.push(pattern)
    }
    result[owner] = list
  }
  return result
}

function validateBoundaryPattern(
  category: 'admin' | 'test',
  pattern: string,
  sourcePatterns: string[],
  seen: string[],
): void {
  const invalid =
    !pattern.startsWith('infrastructure/database/') || pattern.startsWith('infrastructure/database/prisma/')
  if (invalid) throw new Error('数据所有权边界只能登记数据库管理或测试路径 ' + pattern)
  if (category === 'admin' && !pattern.startsWith('infrastructure/database/src/')) {
    throw new Error('数据所有权 admin 边界只能登记数据库管理源码 ' + pattern)
  }
  if (
    category === 'test' &&
    !pattern.startsWith('infrastructure/database/support/') &&
    !pattern.startsWith('infrastructure/database/test/')
  ) {
    throw new Error('数据所有权 test 边界只能登记数据库支持或测试路径 ' + pattern)
  }
  if ([...sourcePatterns, ...seen].some((other) => patternsOverlap(other, pattern))) {
    throw new Error('数据所有权边界与源码映射或其它边界重叠 ' + pattern)
  }
  seen.push(pattern)
}

function validateBoundaryKeys(value: Record<string, unknown>): void {
  for (const key of Object.keys(value)) {
    if (key !== 'admin' && key !== 'test') throw new Error('数据所有权边界类别无效 ' + key)
  }
}

function validateBoundaries(value: unknown, sourcePatterns: string[]): AccessBoundaries {
  if (value === undefined) return {}
  if (!isRecord(value)) throw new Error('数据所有权边界必须是对象')
  validateBoundaryKeys(value)
  const result: AccessBoundaries = {}
  const seen: string[] = []
  for (const key of ['admin', 'test'] as const) {
    const raw = value[key]
    if (raw === undefined) continue
    const list = validatePathList(raw, '边界 ' + key + ' ')
    for (const pattern of list) validateBoundaryPattern(key, pattern, sourcePatterns, seen)
    result[key] = list
  }
  return result
}

function validateTestTables(value: unknown, sources: string[], tables: Table[]) {
  if (value === undefined) return {}
  if (!isRecord(value)) throw new Error('数据所有权测试表登记必须是对象')
  const known = new Set(tables.map(qualified))
  const testTables: Record<string, string[]> = {}
  for (const [file, names] of Object.entries(value)) {
    if (!/^apps\/api\/test\/[a-z0-9-]+\.mts$/u.test(file) || !sources.includes(file))
      throw new Error('数据所有权测试表须绑定已登记的 API 测试文件 ' + file)
    const list = validatePathList(names, '测试表 ' + file + ' ')
    if (!list.length || list.length !== new Set(list).size || list.some((name) => !known.has(name)))
      throw new Error('数据所有权测试表缺失、重复或未登记 ' + file)
    testTables[file] = list
  }
  return { testTables }
}

export function validateRegistry(value: unknown): OwnershipRegistry {
  if (!isRecord(value)) throw new Error('数据所有权登记必须是对象')
  for (const key of Object.keys(value)) {
    if (key !== 'tables' && key !== 'sources' && key !== 'boundaries' && key !== 'testTables') {
      throw new Error('数据所有权登记包含未知字段 ' + key)
    }
  }
  if (!Array.isArray(value.tables) || value.tables.length === 0) {
    throw new Error('数据所有权登记不能为空')
  }
  validate(value.tables)
  const tables = value.tables as Table[]
  const owners = new Set(tables.map((row) => row.owner))
  const sources = validateSources(value.sources, owners)
  const paths = Object.values(sources).flat()
  const boundaries = validateBoundaries(value.boundaries, paths)
  return {
    tables,
    sources,
    ...validateTestTables(value.testTables, paths, tables),
    ...(Object.keys(boundaries).length > 0 ? { boundaries } : {}),
  }
}

// 用于临时数据库验证。角色、表须预先建立，运行账号不持有表所有权。
export function permissions(rows: Table[]): string {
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
