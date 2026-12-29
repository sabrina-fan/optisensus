import type { TaskHarness } from './tasks-http-harness.mts'
import { actionReviewScenarios, checkReviewVersion } from './budget-review-http-actions.mts'
import { checkReviewPages } from './budget-review-http-pages.mts'
import { queueReviewScenarios } from './budget-review-http-queue.mts'

export const budgetReviewScenarios: readonly (readonly [string, (h: TaskHarness) => Promise<void>])[] = [
  ...queueReviewScenarios,
  ...actionReviewScenarios,
  ['BPA-06 确认版本必传，陈旧依据不得释放，原意图仍返回原始快照', checkReviewVersion],
  ['BPA-06 201 笔同毫秒边界、末页、筛选与游标隔离', checkReviewPages],
]
