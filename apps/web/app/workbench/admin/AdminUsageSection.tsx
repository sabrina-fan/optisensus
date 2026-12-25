'use client'

import { fetchAdminUsageSummary } from '../../../lib/admin-console-client.ts'
import type {
  UsageAccount,
  UsageLedgerEntry,
  UsageReservation,
  UsageSummary,
} from '../../../lib/integration-types.ts'
import styles from '../settings/models/ModelSettingsPanel.module.css'
import { AdminSectionHeader } from './AdminShared.tsx'
import { useAdminData } from './use-admin-data.ts'

const TOTALS: readonly [keyof UsageSummary['totals'], string, string][] = [
  ['limitAmount', '预算上限', 'admin-usage-limit'],
  ['reservedAmount', '已预占', 'admin-usage-reserved'],
  ['settledAmount', '已结算', 'admin-usage-settled'],
  ['reversedAmount', '已冲正', 'admin-usage-reversed'],
  ['availableAmount', '可用', 'admin-usage-available'],
]

function UsageTotals({ totals }: { totals: UsageSummary['totals'] }) {
  return (
    <dl className={styles.metaGrid}>
      {TOTALS.map(([key, label, testId]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd data-testid={testId}>{totals[key]}</dd>
        </div>
      ))}
    </dl>
  )
}

function UsageAccounts({ accounts }: { accounts: readonly UsageAccount[] }) {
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
          <strong>{account.unit}</strong> 上限 {account.limitAmount} · 预占 {account.reservedAmount} · 结算{' '}
          {account.settledAmount} · 可用 {account.availableAmount}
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
          <strong>{reservation.unit}</strong> 状态 {reservation.status} · 预估 {reservation.estimatedAmount} ·
          结算 {reservation.settledAmount} · 实测 {reservation.measuredQuantity ?? '—'}
        </li>
      ))}
    </ul>
  )
}

function UsageLedger({ entries }: { entries: readonly UsageLedgerEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-usage-ledger-empty">
        暂无账本记录。
      </p>
    )
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} data-testid="admin-usage-ledger">
        <thead>
          <tr>
            <th>单位</th>
            <th>类型</th>
            <th>预占增量</th>
            <th>结算增量</th>
            <th>冲正增量</th>
            <th>原因</th>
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
              <td>{entry.unit}</td>
              <td>{entry.kind}</td>
              <td>{entry.reservedDelta}</td>
              <td>{entry.settledDelta}</td>
              <td>{entry.reversedDelta}</td>
              <td>{entry.reason ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function UsageBody({ summary }: { summary: UsageSummary }) {
  return (
    <>
      <UsageTotals totals={summary.totals} />
      <p className={styles.metaText} data-testid="admin-usage-counts">
        预算账户 {summary.counts.accounts} · 预占 {summary.counts.reservations} · 账本{' '}
        {summary.counts.ledgerEntries}
      </p>
      <UsageAccounts accounts={summary.accounts} />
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
