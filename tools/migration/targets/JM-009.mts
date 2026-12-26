import { runAdapter } from '../adapter.mts'
const { computeBudgetEstimate } = await import('../../../apps/api/src/jm/budget-estimate.ts')
await runAdapter((input: Parameters<typeof computeBudgetEstimate>[0]) => {
  const estimate = computeBudgetEstimate(input)
  return {
    rows: estimate.rows.map((row) => [
      row.profile.resolution,
      row.estimated_amount,
      row.reserved_amount,
      row.actual_spent_amount,
    ]),
    remaining: estimate.estimated_remaining,
    total: estimate.estimated_total,
    shortfall: estimate.shortfall,
    paused: estimate.paused,
    reason: estimate.pause_reason,
    balanced: estimate.reconciliation.balanced,
  }
})
