import type { UnitTotal } from '../../../lib/admin-usage-page.ts'
import { decimalFromMicros } from '../../../lib/cny.ts'
import { feeUnit, usageUnit } from '../../../lib/usage-amount.ts'
import { unitLabel, unknownFeeLabel } from '../../../lib/usage-units.ts'
import styles from '../BudgetUnitTotals.module.css'

const fields = [
  ['limitAmount', '预算上限', 'limit'],
  ['reservedAmount', '已预占', 'reserved'],
  ['settledAmount', '已结算', 'settled'],
  ['reversedAmount', '已冲正', 'reversed'],
  ['availableAmount', '可用', 'available'],
] as const

function amounts(row: UnitTotal, yuan: boolean) {
  const unknown = row.unit === feeUnit && row.feeCurrency === null
  const prefix = unknown ? 'admin-usage-unknown' : yuan ? 'admin-usage-cny' : 'admin-usage'
  return (
    <dl className={styles.totals}>
      {fields.map(([key, label, id]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd data-testid={prefix + '-' + id}>
            {unknown ? '待核对' : yuan ? decimalFromMicros(BigInt(row[key])) + ' 元' : row[key]}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function AdminUsageTotals({ groups }: { groups: UnitTotal[] }) {
  return groups.map((row) => {
    const yuan = row.feeCurrency === 'CNY'
    const unknown = row.unit === feeUnit && !yuan
    return (
      <div
        key={JSON.stringify([row.unit, row.feeCurrency])}
        className={styles.group}
        data-unit={row.unit}
        data-testid="budget-unit-total"
      >
        <strong>{unknown ? unknownFeeLabel : yuan ? usageUnit(row.unit) : unitLabel(row.unit)}</strong>
        {amounts(row, yuan)}
        {yuan && (
          <details>
            <summary>旧版协议明细</summary>
            <strong>{unitLabel(row.unit)}</strong>
            {amounts(row, false)}
          </details>
        )}
      </div>
    )
  })
}
