import { budgetTotalsByUnit, unitLabel, type UsageTotals } from '../../lib/usage-units.ts'
import styles from './BudgetUnitTotals.module.css'

const fields = [
  ['limitAmount', '预算上限', 'limit'],
  ['reservedAmount', '已预占', 'reserved'],
  ['settledAmount', '已结算', 'settled'],
  ['reversedAmount', '已冲正', 'reversed'],
  ['availableAmount', '可用', 'available'],
] as const

type Props = {
  accounts: readonly (UsageTotals & { unit: string })[]
  testPrefix: string
  groupDigits?: boolean
}

export function BudgetUnitTotals({ accounts, testPrefix, groupDigits }: Props) {
  return budgetTotalsByUnit(accounts).map((row) => (
    <div key={row.unit} data-unit={row.unit} data-testid="budget-unit-total" className={styles.group}>
      <strong>{unitLabel(row.unit)}</strong>
      <dl className={styles.totals}>
        {fields.map(([key, label, testKey]) => {
          const value = row[key]
          return (
            <div key={key}>
              <dt>{label}</dt>
              <dd data-testid={testPrefix + '-' + testKey}>
                {value === null ? '—' : groupDigits ? value.toLocaleString('zh-CN') : value.toString()}
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  ))
}
