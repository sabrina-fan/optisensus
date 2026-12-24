import assert from 'node:assert/strict'
import {
  OWNERSHIP,
  batchRows,
  type OwnedTable,
  type RuntimeDatabase,
  type RuntimeRole,
  type SyntheticBatch,
} from '../src/index.mts'

type Row = Record<string, unknown>

type DelegateLike = {
  findMany(args?: Record<string, unknown>): Promise<Row[]>
  create(args: { data: Row }): Promise<Row>
  count(): Promise<number>
}

function delegateOf(client: object, name: string): DelegateLike {
  const value = (client as Record<string, unknown>)[name]
  if (
    typeof value !== 'object' ||
    value === null ||
    typeof (value as { findMany?: unknown }).findMany !== 'function' ||
    typeof (value as { create?: unknown }).create !== 'function' ||
    typeof (value as { count?: unknown }).count !== 'function'
  ) {
    throw new Error(`Prisma 客户端缺少模型委托 ${name}`)
  }
  return value as DelegateLike
}

function readerForRole(db: RuntimeDatabase, role: RuntimeRole): object {
  switch (role) {
    case 'auth_app':
      return db.auth
    case 'identity_app':
      return db.identity
    case 'project_app':
      return db.project
    case 'assets_app':
      return db.assets
    case 'templates_app':
      return db.templates
    case 'canvas_app':
      return db.canvas
    case 'books_app':
      return db.books
    case 'imports_app':
      return db.imports
    case 'delivery_app':
      return db.delivery
  }
}

export function expectedTableCounts(batch: SyntheticBatch): Record<string, number> {
  const rows = batchRows(batch)
  const counts: Record<string, number> = {}
  for (const entry of OWNERSHIP) {
    counts[`${entry.schema}.${entry.table}`] = (rows[`${entry.schema}.${entry.table}`] ?? []).length
  }
  return counts
}

export function expectedTotal(batch: SyntheticBatch): number {
  return Object.values(expectedTableCounts(batch)).reduce((total, count) => total + count, 0)
}

function normalizeRow(row: Row): Row {
  const normalized: Row = {}
  for (const key of Object.keys(row).sort()) {
    const value = row[key]
    normalized[key] = value instanceof Date ? value.toISOString() : value
  }
  return normalized
}

function byId(a: Row, b: Row): number {
  return String(a.id).localeCompare(String(b.id))
}

export async function assertSeededReadback(db: RuntimeDatabase, batch: SyntheticBatch): Promise<void> {
  const rows = batchRows(batch)
  for (const entry of OWNERSHIP) {
    const delegate = delegateOf(readerForRole(db, entry.role), entry.delegate)
    const actual = await delegate.findMany()
    const expected = (rows[`${entry.schema}.${entry.table}`] ?? []) as Row[]
    const label = `${entry.schema}.${entry.table} (${entry.role})`
    assert.equal(await delegate.count(), expected.length, `行数不符 ${label}`)
    assert.deepEqual(
      actual.map(normalizeRow).sort(byId),
      expected.map(normalizeRow).sort(byId),
      `记录内容不符 ${label}`,
    )
  }
}

export function entriesForOtherRoles(role: RuntimeRole): readonly OwnedTable[] {
  return OWNERSHIP.filter((entry) => entry.role !== role)
}
