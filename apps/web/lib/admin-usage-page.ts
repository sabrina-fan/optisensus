import { asRecord } from './identity-client.ts'
import { parseUsageSummary } from './integration-parsers.ts'
import type { UsageSummary } from './integration-types.ts'
import { feeUnit } from './usage-amount.ts'
import { totalKeys, type UsageTotals } from './usage-units.ts'

export type UnitTotal = UsageTotals<string> & { unit: string; feeCurrency: 'CNY' | null }
export type AdminUsagePage = UsageSummary & {
  totalsByUnit?: UnitTotal[]
  nextCursor: string | null
  cursors: readonly string[]
}
function total(value: unknown): UnitTotal | undefined {
  const row = asRecord(value)
  if (!row || typeof row.unit !== 'string' || !row.unit) return
  if (row.feeCurrency !== null && (row.feeCurrency !== 'CNY' || row.unit !== feeUnit)) return
  if (!totalKeys.every((key) => typeof row[key] === 'string' && /^-?\d+$/u.test(row[key]))) return
  return row as UnitTotal
}
function groups(value: unknown, count: number) {
  if (!Array.isArray(value)) return
  const result: UnitTotal[] = []
  for (const entry of value) {
    const parsed = total(entry)
    if (!parsed || result.some((r) => r.unit === parsed.unit && r.feeCurrency === parsed.feeCurrency)) return
    result.push(parsed)
  }
  return Boolean(count) === Boolean(result.length) ? result : undefined
}
function append<T extends { id: string }>(prior: T[], page: T[], count: number, more: boolean) {
  if (page.length > Math.min(20, count - prior.length)) return
  const rows = [...prior, ...page]
  if (!more && rows.length !== count) return
  if (new Set(rows.map((r) => r.id)).size !== rows.length) return
  return rows
}
const lists = ['accounts', 'reservations', 'ledgerEntries'] as const
function merge(summary: UsageSummary, previous: AdminUsagePage | undefined, more: boolean) {
  const { counts } = summary
  const prior = previous ?? { accounts: [], reservations: [], ledgerEntries: [] }
  const accounts = append(prior.accounts, summary.accounts, counts.accounts, more)
  const reservations = append(prior.reservations, summary.reservations, counts.reservations, more)
  const ledgerEntries = append(prior.ledgerEntries, summary.ledgerEntries, counts.ledgerEntries, more)
  if (!accounts || !reservations || !ledgerEntries) return
  const result = { accounts, reservations, ledgerEntries }
  if (more && lists.every((key) => result[key].length === counts[key])) return
  return result
}

function validCursor(cursor: unknown, cursors: readonly string[]): cursor is string | null {
  return (
    cursor === null || (typeof cursor === 'string' && cursor.trim().length > 0 && !cursors.includes(cursor))
  )
}

function pageRows(summary: UsageSummary, previous: AdminUsagePage | undefined, more: boolean) {
  if (previous && lists.some((key) => previous.counts[key] !== summary.counts[key])) return
  if (more && lists.every((key) => !summary[key].length)) return
  return merge(summary, previous, more)
}

export function parseAdminUsagePage(payload: unknown, previous?: AdminUsagePage): AdminUsagePage | undefined {
  const row = asRecord(payload)
  if (!row) return
  const summary = parseUsageSummary(row)
  if (!summary) return
  const { nextCursor } = row
  if (!previous && nextCursor === undefined) return { ...summary, cursors: [], nextCursor: null }
  const cursors = previous ? previous.cursors : []
  if (!validCursor(nextCursor, cursors)) return
  const totalsByUnit = groups(row.totalsByUnit, summary.counts.accounts)
  if (!totalsByUnit) return
  const rows = pageRows(summary, previous, nextCursor !== null)
  if (!rows) return
  return {
    ...summary,
    ...rows,
    totalsByUnit,
    nextCursor,
    cursors: nextCursor ? [...cursors, nextCursor] : cursors,
  }
}
