import { decimalFromMicros } from '../../lib/cny.ts'
import { feeUnit, usageUnit, type UsageAmount } from '../../lib/usage-amount.ts'
import { budgetTotalsByUnit, unknownFeeLabel, unitLabel, type UsageTotals } from '../../lib/usage-units.ts'
import styles from './BudgetUnitTotals.module.css'

const fields = [
  ['limitAmount', '预算上限', 'limit'],
  ['reservedAmount', '已预占', 'reserved'],
  ['settledAmount', '已结算', 'settled'],
  ['reversedAmount', '已冲正', 'reversed'],
  ['availableAmount', '可用', 'available'],
] as const

type Props = {
  accounts: readonly (UsageTotals<UsageAmount> & { unit: string; legacyAmounts?: true })[]
  testPrefix: string
  groupDigits?: boolean
  showCny?: boolean
}

type Row = ReturnType<typeof budgetTotalsByUnit>[number]

function Values({
  row,
  prefix,
  cny,
  groupDigits,
}: {
  row: Row
  prefix: string
  cny: boolean
  groupDigits: boolean
}) {
  return (
    <dl className={styles.totals}>
      {fields.map(([key, label, testKey]) => {
        const value = row[key]
        return (
          <div key={key}>
            <dt>{label}</dt>
            <dd data-testid={prefix + '-' + testKey}>
              {value === null
                ? '待核对'
                : cny
                  ? decimalFromMicros(value) + ' 元'
                  : groupDigits
                    ? value.toLocaleString('zh-CN')
                    : value.toString()}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

export function BudgetUnitTotals({ accounts, testPrefix, groupDigits = false, showCny = false }: Props) {
  return budgetTotalsByUnit(accounts).map((row) => {
    const cny = showCny && row.unit === feeUnit && !row.unknownCurrency
    const legacy =
      cny &&
      accounts
        .filter((item) => item.unit === row.unit && item.limitAmount !== null)
        .every((item) => item.legacyAmounts || typeof item.limitAmount === 'number')
    return (
      <div
        key={row.unknownCurrency ? 'unknown-fee' : row.unit}
        data-unit={row.unit}
        data-testid="budget-unit-total"
        className={styles.group}
      >
        <strong>
          {row.unknownCurrency ? unknownFeeLabel : cny ? usageUnit(row.unit) : unitLabel(row.unit)}
        </strong>
        <Values
          row={row}
          prefix={row.unknownCurrency ? testPrefix + '-unknown' : cny ? testPrefix + '-cny' : testPrefix}
          cny={cny}
          groupDigits={groupDigits}
        />
        {legacy && (
          <details>
            <summary>旧版协议明细</summary>
            <strong>{unitLabel(row.unit)}</strong>
            <Values row={row} prefix={testPrefix} cny={false} groupDigits={groupDigits} />
          </details>
        )}
      </div>
    )
  })
}
