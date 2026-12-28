import { formatCny, readCny } from './cny.ts'
import type { ModelUsage } from './model-settings-types.ts'

export function ModelFee({ usage, legacyUnit }: { usage: ModelUsage; legacyUnit?: 'micros' | '微元' }) {
  const { providerFeeMicros, providerFeeCny } = usage
  if (providerFeeMicros === undefined && providerFeeCny === undefined) return <>费用未回传，待核对</>
  const fee = readCny(providerFeeCny, providerFeeMicros)
  return (
    <>
      <span data-testid="model-fee-cny">{formatCny(fee)}</span>
      {legacyUnit && providerFeeMicros !== undefined && fee && (
        <details>
          <summary>旧版协议明细</summary>
          {providerFeeMicros} {legacyUnit}
        </details>
      )}
    </>
  )
}
