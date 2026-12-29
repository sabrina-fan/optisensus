import type { TaskHarness } from './tasks-http-harness.mts'
import { actionReviewScenarios } from './budget-review-http-actions.mts'
import { queueReviewScenarios } from './budget-review-http-queue.mts'

export const budgetReviewScenarios: readonly (readonly [string, (h: TaskHarness) => Promise<void>])[] = [
  ...queueReviewScenarios,
  ...actionReviewScenarios,
]
