import type { StudioJobReservation } from '../../../../../../lib/frame-studio-api-types.ts'
import { reservationStatusLabel } from '../../../../../../lib/frame-jobs-types.ts'
import { feeUnit, rawQuantity, usageText, usageUnit } from '../../../../../../lib/usage-amount.ts'
import styles from './FrameUsageSummary.module.css'

function amount(entry: StudioJobReservation, pending: boolean) {
  const { unit, status, estimatedAmount, settledAmount, reversedAmount, releasedAmount } = entry
  if (pending) return '结算待核对'
  if (status === 'reserved') return '预估 ' + usageText(unit, estimatedAmount)
  if (status === 'released')
    return releasedAmount === undefined ? '' : '释放 ' + usageText(unit, releasedAmount)
  if (status !== 'settled') return '结算待核对'
  const settled = usageText(unit, settledAmount)
  const reversed = rawQuantity(reversedAmount)
  return reversed !== undefined && String(reversed) !== '0'
    ? settled + ' · 冲正 ' + usageText(unit, reversedAmount)
    : settled
}

export function FrameUsageSummary({
  status,
  reservations,
}: {
  status: string
  reservations: readonly StudioJobReservation[]
}) {
  const pending = status === 'awaiting_verification' || status === 'dispatching'
  return (
    <section aria-label="用量摘要" className={styles.summary} data-testid="frame-usage-summary">
      <strong>用量</strong>
      {reservations.length === 0 && <span>{pending ? '平台执行与用量待核对' : '暂无预算预留记录'}</span>}
      {reservations.map((entry) => (
        <span className={styles.line} key={entry.reservationId}>
          <span>
            {entry.unit === feeUnit
              ? '供应商费用'
              : entry.unit === 'compute_ms'
                ? '计算时长（毫秒）'
                : usageUnit(entry.unit)}
          </span>
          <span>{reservationStatusLabel(entry.status)}</span>
          <span>{amount(entry, pending)}</span>
        </span>
      ))}
    </section>
  )
}
