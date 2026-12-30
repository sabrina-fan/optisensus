'use client'
import { type ReactNode, useMemo, useState } from 'react'
import { BudgetReviewPanel } from './BudgetReviewPanel.tsx'
import { displayAccount } from '../../../lib/usage-units.ts'
import { feeUnit, usageText, usageUnit, type UsageAmount } from '../../../lib/usage-amount.ts'

import { AdminUsageTotals } from './AdminUsageTotals.tsx'
import { manager, issueOf, type Scope } from '../../../lib/budget-review.ts'
import { useClientActionLifecycle } from '../../../lib/client-action-lifecycle.ts'
import type { AdminUsagePage } from '../../../lib/admin-usage-page.ts'
import { adminAccessDenied, fetchAdminUsageSummary } from '../../../lib/admin-console-client.ts'
import type { UsageLedgerEntry, UsageReservation, UsageSummary } from '../../../lib/integration-types.ts'
import amount from '../AmountTable.module.css'
import styles from '../settings/models/SettingsPrimitives.module.css'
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

function knownCurrency(unit: string, amount: UsageAmount) {
  return unit !== feeUnit || (amount !== null && typeof amount === 'object')
}
function summaryUnit(unit: string, amount: UsageAmount) {
  return knownCurrency(unit, amount) ? usageUnit(unit) : '供应商费用（币种未知）'
}
function summaryText(unit: string, amount: UsageAmount) {
  return knownCurrency(unit, amount) ? usageText(unit, amount) : '待核对'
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
          <strong>{summaryUnit(reservation.unit, reservation.estimatedAmount)}</strong> 状态{' '}
          {reservation.status} · 预估 {summaryText(reservation.unit, reservation.estimatedAmount)} · 结算{' '}
          {summaryText(reservation.unit, reservation.settledAmount)} · 冲正{' '}
          {summaryText(reservation.unit, reservation.reversedAmount)} · 实测{' '}
          {summaryText(reservation.unit, reservation.measuredQuantity)}
        </li>
      ))}
    </ul>
  )
}

const ledgerColumns: [string, (entry: UsageLedgerEntry) => string][] = [
  ['单位', (entry) => summaryUnit(entry.unit, entry.reservedDelta)],
  ['类型', (entry) => entry.kind],
  ['预占增量', (entry) => summaryText(entry.unit, entry.reservedDelta)],
  ['结算增量', (entry) => summaryText(entry.unit, entry.settledDelta)],
  ['冲正增量', (entry) => summaryText(entry.unit, entry.reversedDelta)],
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
          {entries.map((entry) => (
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

function Breakdown({
  label,
  count,
  children,
  expanded = false,
}: {
  label: string
  count: number
  children: ReactNode
  expanded?: boolean
}) {
  if (!count) return children
  return (
    <details open={expanded}>
      <summary>
        {label} · {count}
      </summary>
      {children}
    </details>
  )
}

function TextTotals({ text }: { text: NonNullable<UsageSummary['textUsage']> }) {
  return (
    <section aria-label="通用文本模型" data-testid="admin-text-usage">
      <strong>通用文本模型 · {text.orders} 笔</strong>
      <p className={styles.metaText}>
        {text.totalTokens === null
          ? '用量待回传'
          : text.totalTokens + ' Token（已回传 ' + text.tokenReports + ' 笔）'}
        {' · '}
        {text.calculatedCny === null
          ? '暂无法估算'
          : '估算 ' + text.calculatedCny + ' 元（' + text.estimates + ' 笔）'}
      </p>
      <p className={styles.metaText}>
        {text.chargedCny === null
          ? '实扣待核对'
          : '已核实扣 ' + text.chargedCny + ' 元（' + text.confirmed + ' 笔）'}
        {text.refundedCny !== null && ' · 已退 ' + text.refundedCny + ' 元'}
        {text.pending > 0 && ' · 待核 ' + text.pending + ' 笔'}
        {text.conflicts > 0 && ' · 账单冲突 ' + text.conflicts + ' 笔'}
      </p>
    </section>
  )
}

function UsageBody({ summary, paged }: { summary: AdminUsagePage; paged: boolean }) {
  const accounts = useMemo(() => summary.accounts.map(displayAccount), [summary.accounts])
  return (
    <>
      {summary.textUsage && <TextTotals text={summary.textUsage} />}
      {summary.totalsByUnit ? (
        <AdminUsageTotals groups={summary.totalsByUnit} />
      ) : (
        <BudgetUnitTotals showCny accounts={accounts} testPrefix="admin-usage" />
      )}
      <p className={styles.metaText} data-testid="admin-usage-counts">
        预算账户 {summary.counts.accounts} · 预占 {summary.counts.reservations} · 账本{' '}
        {summary.counts.ledgerEntries}
      </p>
      <Breakdown label="预算账户明细" count={accounts.length}>
        <UsageAccounts accounts={accounts} />
      </Breakdown>
      <Breakdown label="预占明细" count={summary.reservations.length}>
        <UsageReservations reservations={summary.reservations} />
      </Breakdown>
      <Breakdown
        label="账本流水"
        count={summary.ledgerEntries.length}
        expanded={paged || summary.ledgerEntries.length === 1}
      >
        <UsageLedger entries={summary.ledgerEntries} />
      </Breakdown>
    </>
  )
}

type UsageProps = { workspaceId: string; workbench: string | undefined; refreshToken: number }

export function AdminUsageSection(props: UsageProps) {
  return (
    <ScopedUsage key={JSON.stringify([props.workspaceId, props.workbench, props.refreshToken])} {...props} />
  )
}

function UsageDetails({
  initial,
  workspaceId,
  workbench,
  onDenied,
}: Scope & {
  initial: AdminUsagePage
  onDenied: () => void
}) {
  const [summary, setSummary] = useState(initial)
  const task = useClientActionLifecycle<string, 'load', string>(workspaceId + ':' + workbench)
  function load() {
    void task.run({
      execute: async (signal) => {
        await manager({ workspaceId, workbench }, signal)
        return fetchAdminUsageSummary(workspaceId, workbench, summary, signal)
      },
      onSuccess: setSummary,
      failureOf: (error) => (issueOf(error) === 'denied' || adminAccessDenied(error) ? 'denied' : 'failed'),
      onFailure: (error) => {
        if (error === 'denied') onDenied()
      },
    })
  }
  return (
    <>
      <UsageBody summary={summary} paged={summary !== initial} />
      {summary.nextCursor && (
        <div className={styles.actions}>
          <button type="button" className={styles.button} disabled={task.busy} onClick={load}>
            {task.busy ? '正在加载明细…' : '加载更多明细'}
          </button>
          <span role="status">
            已显示账户 {summary.accounts.length} · 预占 {summary.reservations.length} · 流水{' '}
            {summary.ledgerEntries.length}
          </span>
          {task.error && <span role="alert">加载失败，请重试或刷新管理页。</span>}
        </div>
      )}
    </>
  )
}

function hasUsage({ counts }: UsageSummary) {
  return counts.accounts > 0 || counts.ledgerEntries > 0 || counts.reservations > 0
}

function UsageHeader({ summary }: { summary: UsageSummary | undefined }) {
  return (
    <AdminSectionHeader
      title="用量与账本"
      description="按单位核对预算与可用余额。"
      badge={
        <span className={styles.countBadge} data-testid="admin-usage-count">
          {summary ? `${summary.counts.ledgerEntries} 条账本` : '—'}
        </span>
      }
    />
  )
}

function useUsageSummary({ workspaceId, workbench, refreshToken }: UsageProps) {
  const state = useAdminData(
    () =>
      workbench
        ? fetchAdminUsageSummary(workspaceId, workbench)
        : Promise.resolve<AdminUsagePage | undefined>(undefined),
    [workspaceId, workbench, refreshToken],
  )
  const summary = state.loading || state.error ? undefined : state.data
  return { state, summary }
}
function ScopedUsage({ workspaceId, workbench, refreshToken }: UsageProps) {
  const [denied, setDenied] = useState(false)
  const [message, setMessage] = useState('')
  const { state, summary } = useUsageSummary({ workspaceId, workbench, refreshToken })
  if (denied)
    return (
      <p role="alert" className={styles.noticeError}>
        权限或访问范围已变更，请刷新管理页。
      </p>
    )
  return (
    <section className={styles.section} data-testid="admin-usage-section">
      <UsageHeader summary={summary} />
      {!workbench ? (
        <p className={styles.hint} data-testid="admin-usage-skip">
          当前工作空间尚未开通工作台，无法查看用量。
        </p>
      ) : null}
      {workbench && state.loading ? (
        <p className={styles.metaText} data-testid="admin-usage-loading">
          正在加载用量…
        </p>
      ) : null}
      {state.error ? (
        <p className={styles.noticeError} data-testid="admin-usage-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {message && <div role="status">{message}</div>}
      {workbench && summary ? (
        <>
          {hasUsage(summary) && (
            <BudgetReviewPanel
              workspaceId={workspaceId}
              workbench={workbench}
              onDenied={() => setDenied(true)}
              onSaved={(text) => {
                setMessage(text)
                state.reload()
              }}
            />
          )}
          <UsageDetails
            initial={summary}
            workspaceId={workspaceId}
            workbench={workbench}
            onDenied={() => setDenied(true)}
          />
        </>
      ) : null}
    </section>
  )
}
