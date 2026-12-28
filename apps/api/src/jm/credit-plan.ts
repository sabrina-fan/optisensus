import type { JmBudgetRowView, JmResolution } from './budget-estimate-types.ts'
import { JmError } from './errors.ts'
import type { JmBudgetRequestRecord, JmTaskRecord } from './types.ts'

// 仅用于原版积分规划。720p 的 24 秒有效样本 480 分，480p 的 24/30 秒为 216/270 分。
// 平台价目、预留和回执始终使用微元，不能从样本推算实耗。
function estimate(resolution: JmResolution, seconds: number): number | null {
  if (seconds <= 0 || !Number.isSafeInteger(seconds)) return null
  if (resolution === '720p') return seconds * 20
  if (resolution === '480p') return seconds * 9
  return null
}

function sum(amounts: (number | null)[]): number | null {
  let total = 0
  for (const amount of amounts) {
    if (amount === null) return null
    total += amount
    if (!Number.isSafeInteger(total)) return null
  }
  return total
}

function committedCredits(requests: readonly JmBudgetRequestRecord[]): number | null {
  return sum(
    requests.map((request) => {
      if (request.status === 'released' || request.status === 'cancelled') return 0
      if (request.status === 'settled' && request.reversedAmount === request.settledAmount) return 0
      return estimate(request.resolution, request.durationSec)
    }),
  )
}

export function checkCreditLimit(task: JmTaskRecord, limit?: number) {
  if (limit === undefined || limit === task.creditBudget) return
  const occupied = task.feeCurrency === 'CNY' ? 0 : committedCredits(task.budgetRequests)
  if (occupied !== null && limit < occupied) {
    throw new JmError('JM_BUDGET_INVALID', '积分上限不能低于本轮已占用的规划积分')
  }
}

export function creditPlan(task: JmTaskRecord, quotes: readonly JmBudgetRowView[]) {
  const limit = task.creditBudget
  if (limit == null) return null
  const committed = task.feeCurrency === 'CNY' ? 0 : committedCredits(task.budgetRequests)
  const rows = quotes.map(({ index, duration, profile, state }) => {
    const estimated = state === 'imported' ? 0 : estimate(profile.resolution, duration)
    const pending =
      task.feeCurrency === 'CNY' || state === 'draft' || state === 'released' || state === 'cancelled'
    return { index, estimated, remaining: pending ? estimated : 0 }
  })
  const remaining = sum(rows.map((row) => row.remaining))
  const shortfall =
    committed === null || remaining === null ? null : Math.max(0, committed + remaining - limit)
  return { limit, committed, remaining_estimate: remaining, shortfall, rows }
}
