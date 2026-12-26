import { isDeepStrictEqual } from 'node:util'
import { safeBudgetRequests } from './round-views.js'
import type { JmBudgetRequestRecord, JmTaskRecord } from './types.js'

export type RoundBudgetSource = 'projected' | ((task: JmTaskRecord) => Promise<readonly unknown[]>)

// 旧版快照不含预留键。仅完整归档明细唯一匹配才排除，不能靠重制时间划分轮次。
export async function currentRoundRequests(
  task: JmTaskRecord,
  requests: JmBudgetRequestRecord[],
  source: RoundBudgetSource,
): Promise<JmBudgetRequestRecord[]> {
  const associated = new Set(task.budgetRequests.map((r) => r.ledgerTaskKey))
  const attempts = new Set(task.generationState?.records.map((r) => r.budgetRequestKey))
  const current = requests.filter(
    (r) =>
      r.status === 'reserved' ||
      r.status === 'review_required' ||
      r.roundNumber === undefined ||
      r.roundNumber === task.roundNumber,
  )
  if (task.roundNumber === 1) return current
  const candidates = current.filter(
    (r) =>
      r.roundNumber === undefined &&
      r.status !== 'reserved' &&
      r.status !== 'review_required' &&
      !associated.has(r.ledgerTaskKey) &&
      !attempts.has(r.idempotencyKey),
  )
  if (candidates.length === 0) return current
  // 账本事务内的二次投影只接收已经按轮次读过的任务，新预留一定带轮号。
  if (source === 'projected') return current.filter((r) => !candidates.includes(r))
  const archived = await source(task)
  const views = safeBudgetRequests(requests)
  return current.filter((r) => {
    if (!candidates.includes(r)) return true
    const view = views[requests.indexOf(r)]
    return (
      archived.filter((item) => isDeepStrictEqual(item, view)).length !== 1 ||
      views.filter((item) => isDeepStrictEqual(item, view)).length !== 1
    )
  })
}
