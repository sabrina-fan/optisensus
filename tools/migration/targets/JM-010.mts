import { runAdapter } from '../adapter.mts'
import type { JmOperationDeps, JmProjectContext } from '../../../apps/api/src/jm/ops-shared.ts'
import type { JmTaskRecord, JmTaskMediaRecord, JmLibraryRecord } from '../../../apps/api/src/jm/types.ts'
import type { ModelCapabilityView } from '../../../apps/api/src/mp-005-views.ts'
import type { BudgetAccountRecord, PricingRuleRecord } from '../../../apps/api/src/budget-records.ts'
const { checkGenerationReady } = await import('../../../apps/api/src/jm/model.ops.ts')
const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const { submitGeneration } = await import('../../../apps/api/src/jm/generation-submit.ts')

type Input = {
  context: JmProjectContext
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  profile: ModelCapabilityView
  account: BudgetAccountRecord
  rules: PricingRuleRecord[]
  library: JmLibraryRecord
  request?: Parameters<typeof submitGeneration>[3]
}
await runAdapter(async (input: Input) => {
  let submissions = 0
  const deps: {
    store: Partial<JmOperationDeps['store']>
    models: Partial<JmOperationDeps['models']>
    budget: () => Promise<Partial<Awaited<ReturnType<JmOperationDeps['budget']>>>>
    now: () => Date
  } = {
    store: {
      libraryById: async () => input.library,
      taskById: async () => input.task,
      taskMediaFor: async () => input.media,
      segmentVersionsForTask: async () => [],
      segmentReviewsForTask: async () => [],
      segmentConfirmationsForTask: async () => [],
    },
    now: () => new Date('2026-01-01T00:00:00Z'),
    models: {
      listCapabilities: async () => [input.profile],
      submitInvocation: async () => {
        submissions++
        throw new Error('离线校验意外派发')
      },
    },
    budget: async () => ({
      findActiveJmPricingRules: async () => input.rules,
      budgetSummary: async () => ({ accounts: [input.account], reservations: [], ledgerEntries: [] }),
      listJmLedgerEntriesByTaskKeys: async () => [],
    }),
  }
  const ports = deps as JmOperationDeps
  try {
    if (input.request) {
      const result = await submitGeneration(ports, input.context, input.task.id, input.request)
      return { submissions, replayed: result.replayed }
    }
    const { model } = await checkGenerationReady(ports, input.context, input.task, input.media)
    return { modelId: model.modelId, configVersion: model.configVersion }
  } catch (error) {
    if (
      error instanceof JmError &&
      [
        'JM_MATERIAL_REQUIRED',
        'JM_AUTHORIZATION_REVOKED',
        'JM_MODEL_PARAMETERS_INVALID',
        'JM_TASK_BUDGET_EXCEEDED',
        'JM_BUDGET_EXCEEDED',
        'JM_SEGMENT_REVIEW_REQUIRED',
      ].includes(error.code)
    )
      return input.request ? { error: error.code, submissions } : { error: error.code }
    throw error
  }
})
