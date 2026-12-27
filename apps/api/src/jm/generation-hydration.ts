import {
  generationReferencesOf,
  type JmGenerationRecord,
  type JmGenerationState,
} from './generation-types.ts'
import type { JmTaskRecord } from './types.ts'

type LegacyReferences = Parameters<typeof generationReferencesOf>[0]
export { generationReferencesOf }

export function hydrateLegacyGenerationTask(task: JmTaskRecord): JmTaskRecord {
  const legacy = task as JmTaskRecord & { budgetRequests?: JmTaskRecord['budgetRequests'] | null }
  const budgetRequests = legacy.budgetRequests
  if (budgetRequests !== undefined && budgetRequests !== null && !Array.isArray(budgetRequests)) {
    throw new Error('JM 预算预留记录损坏')
  }
  const state = (task as JmTaskRecord & { generationState?: JmGenerationState | null }).generationState
  let generationState: JmGenerationState | null = null
  if (state !== null && state !== undefined) {
    if (!Array.isArray(state.records)) throw new Error('JM 生成记录损坏')
    generationState = {
      ...state,
      records: state.records.map(
        (record: JmGenerationRecord & LegacyReferences): JmGenerationRecord => ({
          ...record,
          references: [...generationReferencesOf(record)],
        }),
      ),
    }
  }
  return { ...task, budgetRequests: budgetRequests ?? [], generationState }
}
