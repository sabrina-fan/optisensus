import { runAdapter } from '../adapter.mts'
import type { JmOperationDeps, JmProjectContext } from '../../../apps/api/src/jm/ops-shared.ts'
import type { JmTaskRecord, JmTaskMediaRecord } from '../../../apps/api/src/jm/types.ts'
import type { ModelCapabilityView } from '../../../apps/api/src/mp-005-views.ts'
import type { BudgetAccountRecord, PricingRuleRecord } from '../../../apps/api/src/budget-records.ts'
import type { JmSegmentVersionRecord } from '../../../apps/api/src/jm/segment-types.ts'
import type { JmFinalCompositionRecord } from '../../../apps/api/src/jm/composition-types.ts'
const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const { previewRemake, assertRemakePreview } = await import('../../../apps/api/src/jm/generation-remake.ts')
type Input = {
  context: JmProjectContext
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  profile: ModelCapabilityView
  account: BudgetAccountRecord
  rules: PricingRuleRecord[]
  confirmationRules?: PricingRuleRecord[]
  versions: JmSegmentVersionRecord[]
  compositions: JmFinalCompositionRecord[]
  segmentIndex: number
}
await runAdapter(async (input: Input) => {
  let rules = input.rules
  const deps: {
    store: Partial<JmOperationDeps['store']>
    models: Partial<JmOperationDeps['models']>
    budget: () => Promise<Partial<Awaited<ReturnType<JmOperationDeps['budget']>>>>
  } = {
    store: {
      taskById: async () => input.task,
      taskMediaFor: async () => input.media,
      segmentVersionsForTask: async () => input.versions,
      segmentReviewsForTask: async () => [],
      segmentConfirmationsForTask: async () => [],
      taskReferences: async () => [],
      finalCompositionsForTask: async () => input.compositions,
    },
    models: { listCapabilities: async () => [input.profile] },
    budget: async () => ({
      findActiveJmPricingRules: async () => rules,
      budgetSummary: async () => ({ accounts: [input.account], reservations: [], ledgerEntries: [] }),
      listJmLedgerEntriesByTaskKeys: async () => [],
    }),
  }
  const ports = deps as JmOperationDeps
  const { preview } = await previewRemake(ports, input.context, input.task.id, input.segmentIndex)
  if (input.confirmationRules) {
    rules = input.confirmationRules
    try {
      await assertRemakePreview(
        ports,
        input.context,
        input.task,
        input.segmentIndex,
        preview.previewSignature,
      )
      return { confirmation: 'accepted' }
    } catch (error) {
      if (error instanceof JmError && error.code === 'JM_REMAKE_PREVIEW_STALE')
        return { confirmation: error.code }
      throw error
    }
  }
  const { cost, composition } = preview
  return {
    eligible: preview.eligible,
    blockers: preview.blockers.map((b) => b.code),
    current: preview.currentVersion?.versionId,
    next: preview.nextVersionNumber,
    others: preview.otherSegments.map((s) => [s.segmentIndex, s.activeVersionId, s.versionNumber, s.sha256]),
    additional: cost.additionalEstimatedAmount,
    committed: cost.committedAmount,
    remaining: cost.remainingAfter,
    accountRemaining: cost.accountAvailableAfter,
    shortfall: cost.shortfall,
    before: composition?.latestStatus,
    after: composition?.afterStatus,
    changed: composition?.afterStaleSegments.map((s) => s.segmentIndex),
  }
})
