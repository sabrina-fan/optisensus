import { displayAccount } from '../../../lib/usage-units.ts'
import { usageText, usageUnit } from '../../../lib/usage-amount.ts'
import type { UsageLedgerEntry, UsageReservation, UsageSummary } from '../../../lib/integration-types.ts'

import { BudgetUnitTotals } from '../BudgetUnitTotals.tsx'

function AccountRow({ account }: { account: ReturnType<typeof displayAccount> }) {
  return (
    <li data-testid={`integration-account-${account.unit}`} data-unit={account.unit}>
      <strong>{account.label}</strong>
      <span>limit={usageText(account.unit, account.limitAmount)}</span>
      <span>reserved={usageText(account.unit, account.reservedAmount)}</span>
      <span>settled={usageText(account.unit, account.settledAmount)}</span>
      <span>reversed={usageText(account.unit, account.reversedAmount)}</span>
      <span>available={usageText(account.unit, account.availableAmount)}</span>
    </li>
  )
}

function ReservationRow({ reservation }: { reservation: UsageReservation }) {
  return (
    <li data-testid="integration-reservation" data-unit={reservation.unit} data-status={reservation.status}>
      <strong>{usageUnit(reservation.unit)}</strong>
      <span>status={reservation.status}</span>
      <span>estimated={usageText(reservation.unit, reservation.estimatedAmount)}</span>
      <span>settled={usageText(reservation.unit, reservation.settledAmount)}</span>
      <span>reversed={usageText(reservation.unit, reservation.reversedAmount)}</span>
      <span>measured={usageText(reservation.unit, reservation.measuredQuantity)}</span>
    </li>
  )
}

function LedgerRow({ entry }: { entry: UsageLedgerEntry }) {
  return (
    <tr data-testid="integration-ledger-row" data-unit={entry.unit} data-kind={entry.kind}>
      <td>{usageUnit(entry.unit)}</td>
      <td>{entry.kind}</td>
      <td>{usageText(entry.unit, entry.reservedDelta)}</td>
      <td>{usageText(entry.unit, entry.settledDelta)}</td>
      <td>{usageText(entry.unit, entry.reversedDelta)}</td>
      <td>{entry.reason ?? '—'}</td>
    </tr>
  )
}

function LedgerTable({ entries }: { entries: readonly UsageLedgerEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className="integration-empty" data-testid="integration-ledger-empty">
        尚无账本记录。
      </p>
    )
  }
  return (
    <table className="integration-table" data-testid="integration-ledger-table">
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
        {entries.map((entry) => (
          <LedgerRow key={entry.id} entry={entry} />
        ))}
      </tbody>
    </table>
  )
}

export function IntegrationUsage({ usage }: { usage: UsageSummary | undefined }) {
  const accounts = usage?.accounts.map(displayAccount) ?? []
  return (
    <section className="integration-section integration-usage" data-testid="integration-ledger">
      <div className="section-head">
        <div>
          <h2>用量与账本</h2>
          <p className="lede">预算账户、预占与结算账本均来自本机合成业务库。</p>
        </div>
        <span className="count-badge" data-testid="integration-ledger-badge">
          {usage?.counts.ledgerEntries ?? 0} 条账本
        </span>
      </div>
      {!usage ? (
        <p className="integration-empty" data-testid="integration-ledger-pending">
          任务结算后显示用量与账本。
        </p>
      ) : (
        <>
          <BudgetUnitTotals showCny accounts={accounts} testPrefix="integration-total" />
          <div className="integration-two-col">
            <div>
              <h3>预算账户</h3>
              <ul className="integration-list" data-testid="integration-accounts">
                {accounts.map((account) => (
                  <AccountRow key={account.id} account={account} />
                ))}
              </ul>
            </div>
            <div>
              <h3>预占记录</h3>
              <ul className="integration-list" data-testid="integration-reservations">
                {usage.reservations.map((reservation) => (
                  <ReservationRow key={reservation.id} reservation={reservation} />
                ))}
              </ul>
            </div>
          </div>
          <div role="region" aria-label="账本明细" tabIndex={0}>
            <LedgerTable entries={usage.ledgerEntries} />
          </div>
        </>
      )}
    </section>
  )
}
