import type {
  UsageAccount,
  UsageLedgerEntry,
  UsageReservation,
  UsageSummary,
} from '../../../lib/integration-types.ts'

const TOTAL_ROWS: readonly [keyof UsageSummary['totals'], string][] = [
  ['limitAmount', 'integration-total-limit'],
  ['reservedAmount', 'integration-total-reserved'],
  ['settledAmount', 'integration-total-settled'],
  ['reversedAmount', 'integration-total-reversed'],
  ['availableAmount', 'integration-total-available'],
]

function TotalsGrid({ totals }: { totals: UsageSummary['totals'] }) {
  return (
    <dl className="meta compact integration-metrics">
      {TOTAL_ROWS.map(([key, testId]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd data-testid={testId}>{totals[key]}</dd>
        </div>
      ))}
    </dl>
  )
}

function AccountRow({ account }: { account: UsageAccount }) {
  return (
    <li data-testid={`integration-account-${account.unit}`} data-unit={account.unit}>
      <strong>{account.unit}</strong>
      <span>limit={account.limitAmount}</span>
      <span>reserved={account.reservedAmount}</span>
      <span>settled={account.settledAmount}</span>
      <span>available={account.availableAmount}</span>
    </li>
  )
}

function ReservationRow({ reservation }: { reservation: UsageReservation }) {
  return (
    <li data-testid="integration-reservation" data-unit={reservation.unit} data-status={reservation.status}>
      <strong>{reservation.unit}</strong>
      <span>status={reservation.status}</span>
      <span>estimated={reservation.estimatedAmount}</span>
      <span>settled={reservation.settledAmount}</span>
      <span>measured={reservation.measuredQuantity ?? '—'}</span>
    </li>
  )
}

function LedgerRow({ entry }: { entry: UsageLedgerEntry }) {
  return (
    <tr data-testid="integration-ledger-row" data-unit={entry.unit} data-kind={entry.kind}>
      <td>{entry.unit}</td>
      <td>{entry.kind}</td>
      <td>{entry.reservedDelta}</td>
      <td>{entry.settledDelta}</td>
      <td>{entry.reversedDelta}</td>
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
  return (
    <section className="integration-section" data-testid="integration-ledger">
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
          <TotalsGrid totals={usage.totals} />
          <div className="integration-two-col">
            <div>
              <h3>预算账户</h3>
              <ul className="integration-list" data-testid="integration-accounts">
                {usage.accounts.map((account) => (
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
          <LedgerTable entries={usage.ledgerEntries} />
        </>
      )}
    </section>
  )
}
