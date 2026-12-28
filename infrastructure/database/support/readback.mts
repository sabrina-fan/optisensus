import { Decimal } from '@prisma/client/runtime/client'
import assert from 'node:assert/strict'
import {
  OWNERSHIP,
  batchRows,
  clientForRole,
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

const cnyFields: Record<string, string[]> = {
  budget_accounts: ['limitAmount', 'reservedAmount', 'settledAmount', 'reversedAmount'],
  pricing_rule_terms: ['estimateAmount'],
  budget_reservations: ['estimatedAmount', 'settledAmount', 'reversedAmount', 'measuredQuantity'],
  ledger_entries: ['reservedDelta', 'settledDelta', 'reversedDelta'],
  jm_tasks: ['budget', 'spent'],
  jm_task_rounds: ['budget', 'spent'],
}

function expectedRow(table: string, row: Row): Row {
  const expected = normalizeRow(row)
  for (const field of cnyFields[table] ?? []) {
    const value = row[field]
    const key = field + 'Cny'
    if (row.feeCurrency !== 'CNY' || value === null) {
      expected[key] = null
      continue
    }
    assert.ok(typeof value === 'bigint' || typeof value === 'number')
    const micros = BigInt(value)
    const digits = String(micros < 0n ? -micros : micros).padStart(7, '0')
    expected[key] = (micros < 0n ? '-' : '') + digits.slice(0, -6) + '.' + digits.slice(-6)
  }
  return expected
}

function normalizeRow(row: Row): Row {
  const normalized: Row = {}
  for (const key of Object.keys(row).sort()) {
    const value = row[key]
    if (key.endsWith('Cny') && value !== null) {
      assert.ok(value instanceof Decimal)
      normalized[key] = value.toFixed(6)
    } else normalized[key] = value instanceof Date ? value.toISOString() : value
  }
  return normalized
}

function byId(a: Row, b: Row): number {
  return String(a.id).localeCompare(String(b.id))
}

export async function assertSeededReadback(db: RuntimeDatabase, batch: SyntheticBatch): Promise<void> {
  const rows = batchRows(batch)
  for (const entry of OWNERSHIP) {
    const delegate = delegateOf(clientForRole(db, entry.role), entry.delegate)
    const actual = await delegate.findMany()
    const expected = (rows[`${entry.schema}.${entry.table}`] ?? []) as Row[]
    const label = `${entry.schema}.${entry.table} (${entry.role})`
    assert.equal(await delegate.count(), expected.length, `行数不符 ${label}`)
    assert.deepEqual(
      actual.map(normalizeRow).sort(byId),
      expected.map((row) => expectedRow(entry.table, row)).sort(byId),
      `记录内容不符 ${label}`,
    )
  }
}

export function entriesForOtherRoles(role: RuntimeRole): readonly OwnedTable[] {
  return OWNERSHIP.filter((entry) => entry.role !== role)
}
