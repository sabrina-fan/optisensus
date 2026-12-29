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
function groups(value: unknown) {
  if (!Array.isArray(value)) return
  const result: UnitTotal[] = []
  for (const entry of value) {
    const parsed = total(entry)
    if (!parsed || result.some((r) => r.unit === parsed.unit && r.feeCurrency === parsed.feeCurrency)) return
    result.push(parsed)
  }
  return result
}
function append<T extends { id: string }>(prior: T[], page: T[], count: number, more: boolean) {
  if (page.length > Math.min(20, count - prior.length)) return
  const rows = [...prior, ...page]
  if (!more && rows.length !== count) return
  if (new Set(rows.map((r) => r.id)).size !== rows.length) return
  return rows
}
function merge(summary: UsageSummary, previous: AdminUsagePage | undefined, more: boolean) {
  const { counts } = summary
  if (more && !summary.accounts.length && !summary.reservations.length && !summary.ledgerEntries.length)
    return
  const accounts = append(previous?.accounts ?? [], summary.accounts, counts.accounts, more)
  const reservations = append(previous?.reservations ?? [], summary.reservations, counts.reservations, more)
  const ledgerEntries = append(
    previous?.ledgerEntries ?? [],
    summary.ledgerEntries,
    counts.ledgerEntries,
    more,
  )
  if (!accounts || !reservations || !ledgerEntries) return
  if (
    more &&
    accounts.length === counts.accounts &&
    reservations.length === counts.reservations &&
    ledgerEntries.length === counts.ledgerEntries
  )
    return
  return { accounts, reservations, ledgerEntries }
}
export function parseAdminUsagePage(payload: unknown, previous?: AdminUsagePage): AdminUsagePage | undefined {
  const row = asRecord(payload)
  if (!row) return
  const summary = parseUsageSummary(row)
  if (!summary) return
  if (!previous && row.nextCursor === undefined) return { ...summary, cursors: [], nextCursor: null }
  if (
    previous &&
    (['accounts', 'reservations', 'ledgerEntries'] as const).some(
      (key) => previous.counts[key] !== summary.counts[key],
    )
  )
    return
  const { nextCursor } = row
  const cursors = previous?.cursors ?? []
  if (
    nextCursor !== null &&
    (typeof nextCursor !== 'string' || !nextCursor.trim() || cursors.includes(nextCursor))
  )
    return
  const totalsByUnit = groups(row.totalsByUnit)
  if (!totalsByUnit || Boolean(summary.counts.accounts) !== Boolean(totalsByUnit.length)) return
  const rows = merge(summary, previous, nextCursor !== null)
  if (!rows) return
  return {
    ...summary,
    ...rows,
    totalsByUnit,
    nextCursor,
    cursors: nextCursor ? [...cursors, nextCursor] : cursors,
  }
}
