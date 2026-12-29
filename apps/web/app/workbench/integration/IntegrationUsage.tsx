import { decimalFromMicros } from '../../../lib/cny.ts'
import { feeUnit } from '../../../lib/usage-amount.ts'
import { budgetTotalsByUnit, unitLabel, unknownFeeLabel, displayAccount } from '../../../lib/usage-units.ts'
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

const ledgerLabels = new Map([
  ['reserve', '预占'],
  ['settle', '结算'],
  ['reverse', '冲正'],
  ['release', '释放'],
])

function LedgerRow({ entry }: { entry: UsageLedgerEntry }) {
  return (
    <tr data-testid="integration-ledger-row" data-unit={entry.unit} data-kind={entry.kind}>
      <td>{entry.unit === feeUnit ? '供应商费用' : unitLabel(entry.unit)}</td>
      <td>{ledgerLabels.get(entry.kind) ?? entry.kind}</td>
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
      <div className="integration-current">
        <h2>用量与账本</h2>
        <span data-testid="integration-ledger-badge">
          <span data-testid="integration-ledger-count">{usage?.counts.ledgerEntries ?? 0}</span> 条记录
        </span>
      </div>
      {!usage ? (
        <p className="integration-empty" data-testid="integration-ledger-pending">
          任务结算后显示用量与账本。
        </p>
      ) : (
        <>
          <KeyAmounts accounts={accounts} />
          <div role="region" aria-label="账本明细" tabIndex={0}>
            <LedgerTable entries={usage.ledgerEntries} />
          </div>
        </>
      )}
    </section>
  )
}

function KeyAmounts({ accounts }: { accounts: ReturnType<typeof displayAccount>[] }) {
  return (
    <div className="integration-amounts">
      {budgetTotalsByUnit(accounts).map((row) => {
        const fee = row.unit === feeUnit
        const amount = (value: bigint | null) => {
          if (value === null) return '待核对'
          return fee ? decimalFromMicros(value) + ' 元' : value.toString()
        }
        const label = row.unknownCurrency ? unknownFeeLabel : fee ? '供应商费用' : unitLabel(row.unit)
        return (
          <div key={label}>
            <strong>{label}</strong>
            <dl>
              <div>
                <dt>已预占</dt>
                <dd>{amount(row.reservedAmount)}</dd>
              </div>
              <div>
                <dt>已结算</dt>
                <dd>{amount(row.settledAmount)}</dd>
              </div>
              <div>
                <dt>可用</dt>
                <dd>{amount(row.availableAmount)}</dd>
              </div>
            </dl>
          </div>
        )
      })}
    </div>
  )
}

export function RawUsage({ usage }: { usage: UsageSummary }) {
  const accounts = usage.accounts.map(displayAccount)
  return (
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
    </>
  )
}
