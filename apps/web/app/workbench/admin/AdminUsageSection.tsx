'use client'
import { displayAccount } from '../../../lib/usage-units.ts'
import { usageText, usageUnit } from '../../../lib/usage-amount.ts'

import { fetchAdminUsageSummary } from '../../../lib/admin-console-client.ts'
import type { UsageLedgerEntry, UsageReservation, UsageSummary } from '../../../lib/integration-types.ts'
import amount from '../AmountTable.module.css'
import styles from '../settings/models/ModelSettingsPanel.module.css'
import { AdminSectionHeader } from './AdminShared.tsx'
import { useAdminData } from './use-admin-data.ts'

import { BudgetUnitTotals } from '../BudgetUnitTotals.tsx'

function UsageAccounts({ accounts }: { accounts: readonly ReturnType<typeof displayAccount>[] }) {
  if (accounts.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-usage-account-empty">
        暂无预算账户。
      </p>
    )
  }
  return (
    <ul className={styles.list} data-testid="admin-usage-accounts">
      {accounts.map((account) => (
        <li key={account.id} data-testid="admin-usage-account-row" data-unit={account.unit}>
          <strong>{account.label}</strong> 上限 {usageText(account.unit, account.limitAmount)} · 预占{' '}
          {usageText(account.unit, account.reservedAmount)} · 结算{' '}
          {usageText(account.unit, account.settledAmount)} · 冲正{' '}
          {usageText(account.unit, account.reversedAmount)} · 可用{' '}
          {usageText(account.unit, account.availableAmount)}
        </li>
      ))}
    </ul>
  )
}

function UsageReservations({ reservations }: { reservations: readonly UsageReservation[] }) {
  if (reservations.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-usage-reservation-empty">
        暂无预占记录。
      </p>
    )
  }
  return (
    <ul className={styles.list} data-testid="admin-usage-reservations">
      {reservations.map((reservation) => (
        <li
          key={reservation.id}
          data-testid="admin-usage-reservation-row"
          data-unit={reservation.unit}
          data-status={reservation.status}
        >
          <strong>{usageUnit(reservation.unit)}</strong> 状态 {reservation.status} · 预估{' '}
          {usageText(reservation.unit, reservation.estimatedAmount)} · 结算{' '}
          {usageText(reservation.unit, reservation.settledAmount)} · 冲正{' '}
          {usageText(reservation.unit, reservation.reversedAmount)} · 实测{' '}
          {usageText(reservation.unit, reservation.measuredQuantity)}
        </li>
      ))}
    </ul>
  )
}

const ledgerColumns: [string, (entry: UsageLedgerEntry) => string][] = [
  ['单位', (entry) => usageUnit(entry.unit)],
  ['类型', (entry) => entry.kind],
  ['预占增量', (entry) => usageText(entry.unit, entry.reservedDelta)],
  ['结算增量', (entry) => usageText(entry.unit, entry.settledDelta)],
  ['冲正增量', (entry) => usageText(entry.unit, entry.reversedDelta)],
  ['原因', (entry) => entry.reason ?? '—'],
]

function UsageLedger({ entries }: { entries: readonly UsageLedgerEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-usage-ledger-empty">
        暂无账本记录。
      </p>
    )
  }
  return (
    <div
      className={`${styles.tableWrap} ${amount.wrap}`}
      role="region"
      aria-label="用量账本流水表格"
      tabIndex={0}
    >
      <table aria-label="用量账本流水" className={styles.table} data-testid="admin-usage-ledger">
        <thead>
          <tr>
            {ledgerColumns.map(([label]) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.slice(0, 20).map((entry) => (
            <tr
              key={entry.id}
              data-testid="admin-usage-ledger-row"
              data-unit={entry.unit}
              data-kind={entry.kind}
            >
              {ledgerColumns.map(([label, read]) => (
                <td key={label}>
                  <span className={amount.label} aria-hidden="true">
                    {label}
                  </span>
                  <span>{read(entry)}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function UsageBody({ summary }: { summary: UsageSummary }) {
  const accounts = summary.accounts.map(displayAccount)
  return (
    <>
      <BudgetUnitTotals showCny accounts={accounts} testPrefix="admin-usage" />
      <p className={styles.metaText} data-testid="admin-usage-counts">
        预算账户 {summary.counts.accounts} · 预占 {summary.counts.reservations} · 账本{' '}
        {summary.counts.ledgerEntries}
      </p>
      <UsageAccounts accounts={accounts} />
      <UsageReservations reservations={summary.reservations} />
      <UsageLedger entries={summary.ledgerEntries} />
    </>
  )
}

export function AdminUsageSection({
  workspaceId,
  workbench,
  refreshToken,
}: {
  workspaceId: string
  workbench: string | undefined
  refreshToken: number
}) {
  const state = useAdminData(
    () =>
      workbench
        ? fetchAdminUsageSummary(workspaceId, workbench)
        : Promise.resolve<UsageSummary | undefined>(undefined),
    [workspaceId, workbench, refreshToken],
  )
  return (
    <section className={styles.section} data-testid="admin-usage-section">
      <AdminSectionHeader
        title="用量与账本"
        description="复用用量汇总接口，展示预算、预占与账本记录，不包含内部命名空间。"
        badge={
          <span className={styles.countBadge} data-testid="admin-usage-count">
            {state.data ? `${state.data.counts.ledgerEntries} 条账本` : '—'}
          </span>
        }
      />
      {!workbench ? (
        <p className={styles.hint} data-testid="admin-usage-skip">
          当前工作空间尚未开通工作台，无法查看用量。
        </p>
      ) : null}
      {workbench && state.loading && !state.data ? (
        <p className={styles.metaText} data-testid="admin-usage-loading">
          正在加载用量…
        </p>
      ) : null}
      {workbench && state.error ? (
        <p className={styles.noticeError} data-testid="admin-usage-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {workbench && state.data ? <UsageBody summary={state.data} /> : null}
    </section>
  )
}
