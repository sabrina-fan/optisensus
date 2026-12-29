import { budgetReviewRequestDigest } from './budget-review-state.js'
import { toAccount, toLedgerEntry, toReservation } from './budget-records.js'
import { TaskError } from './task-policy.js'
import { SUMMARY_ACCOUNT_ORDER, summaryAccountFilter, summaryWhere } from './usage-store-policy.js'
import type { BudgetSummary, BudgetSummaryFilter, SummaryPageRequest } from './usage-store-types.js'
import { accountTotals } from './usage-totals.js'

type Row = Record<string, unknown>
type Read = (args: Row) => Promise<Row[]>
export type SummaryReader = {
  accounts: Read
  reservations: Read
  entries: Read
  countReservations: (where: Row) => Promise<number>
  countEntries: (where: Row) => Promise<number>
}

type Position = string | null
type Positions = [Position, Position, Position]

function token(filter: BudgetSummaryFilter, positions: Positions) {
  const { page, visibleProjectIds, ...scope } = filter
  const digest = budgetReviewRequestDigest({
    ...scope,
    projects: visibleProjectIds?.toSorted(),
    actor: page?.actor,
    manager: page?.manager,
    size: page?.pageSize,
    positions,
  })
  return Buffer.from(JSON.stringify([...positions, digest])).toString('base64url')
}

function startPositions(filter: BudgetSummaryFilter): Positions {
  const cursor = filter.page?.cursor
  if (!cursor) return ['', '', '']
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString())
  } catch {
    throw new TaskError('INVALID_INPUT', '用量游标无效')
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length !== 4 ||
    !parsed.every((item) => item === null || (typeof item === 'string' && item.length > 0))
  )
    throw new TaskError('INVALID_INPUT', '用量游标无效')
  const positions: Positions = [parsed[0], parsed[1], parsed[2]]
  if (token(filter, positions) !== cursor) throw new TaskError('INVALID_INPUT', '用量游标范围不匹配')
  return positions
}

const BATCH = 256

// 仅取关联账户编号。按编号跳过整组，避免为同一账户读回所有预留。
async function linkedAccounts(read: Read, scoped: Row) {
  const ids = new Set<string>()
  let after: string | undefined
  for (;;) {
    const rows = await read({
      where: after ? { ...scoped, accountId: { gt: after } } : scoped,
      orderBy: { accountId: 'asc' },
      select: { accountId: true },
      take: BATCH,
    })
    for (const row of rows) ids.add(String(row.accountId))
    if (rows.length < BATCH) return ids
    after = String(rows.at(-1)!.accountId)
  }
}

function continuation(id: string) {
  return id ? { cursor: { id }, skip: 1 } : {}
}

async function* readAccounts(reader: SummaryReader, filter: BudgetSummaryFilter, page: SummaryPageRequest) {
  const linked =
    filter.taskId !== undefined || filter.projectId !== undefined
      ? await linkedAccounts(reader.reservations, summaryWhere(filter))
      : undefined
  const where = { ...summaryAccountFilter(filter), ...(!page.manager && { userId: page.actor }) }
  let after = ''
  for (;;) {
    const rows = await reader.accounts({
      where,
      orderBy: [...SUMMARY_ACCOUNT_ORDER, { id: 'asc' }],
      take: BATCH,
      ...continuation(after),
    })
    for (const row of rows) {
      if (!linked || linked.has(String(row.id))) yield toAccount(row)
    }
    if (rows.length < BATCH) break
    after = String(rows.at(-1)!.id)
  }
}
async function accountPage(
  reader: SummaryReader,
  filter: BudgetSummaryFilter,
  page: SummaryPageRequest,
  anchor: Position,
) {
  const totals = accountTotals()
  const rows = []
  let count = 0
  let ready = anchor === ''
  for await (const row of readAccounts(reader, filter, page)) {
    totals.add(row)
    count++
    if (ready && rows.length <= page.pageSize) rows.push(row)
    if (row.id === anchor) ready = true
  }
  if (anchor && !ready) throw new TaskError('INVALID_INPUT', '用量账户游标失效')
  return {
    rows: rows.slice(0, page.pageSize),
    count,
    ...totals.result(false, true),
    next: rows.length > page.pageSize ? rows[page.pageSize - 1]!.id : null,
  }
}

async function datedPage(read: Read, where: Row, size: number, anchor: Position) {
  if (anchor === null) return { rows: [], next: null }
  const rows = await read({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: size + 1,
    ...continuation(anchor),
  })
  return { rows: rows.slice(0, size), next: rows.length > size ? String(rows[size - 1]!.id) : null }
}

export async function summaryPage(
  reader: SummaryReader,
  filter: BudgetSummaryFilter,
  page: SummaryPageRequest,
): Promise<BudgetSummary> {
  const [account, reservation, entry] = startPositions(filter)
  const where = summaryWhere(filter)
  const [accounts, reservations, entries, reservationCount, entryCount] = await Promise.all([
    accountPage(reader, filter, page, account),
    datedPage(reader.reservations, where, page.pageSize, reservation),
    datedPage(reader.entries, where, page.pageSize, entry),
    reader.countReservations(where),
    reader.countEntries(where),
  ])
  const positions: Positions = [accounts.next, reservations.next, entries.next]
  const rows = reservations.rows.map(toReservation)
  // 释放流水和预留不保证同页，按本页预留补查人工处置标记。
  const ids = rows.filter((row) => row.releaseReason !== null).map((row) => row.id)
  const releases =
    !page.manager && ids.length
      ? await reader.entries({
          where: { ...where, kind: 'release', reviewActionId: { not: null }, reservationId: { in: ids } },
          select: { reservationId: true },
          take: ids.length,
        })
      : []
  const manual = new Set(releases.map((row) => row.reservationId))
  return {
    accounts: accounts.rows,
    reservations: rows.map((row) => (manual.has(row.id) ? { ...row, releaseReason: null } : row)),
    ledgerEntries: entries.rows.map(toLedgerEntry),
    page: {
      counts: { accounts: accounts.count, reservations: reservationCount, ledgerEntries: entryCount },
      totals: accounts.totals,
      totalsByUnit: accounts.totalsByUnit ?? [],
      nextCursor: positions.every((id) => id === null) ? null : token(filter, positions),
    },
  }
}
