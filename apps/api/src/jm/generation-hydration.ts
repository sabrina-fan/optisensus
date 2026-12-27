import type {
  JmGenerationReferenceRecord,
  JmGenerationRecord,
  JmGenerationState,
} from './generation-types.ts'
import type { JmTaskRecord } from './types.ts'

type LegacyReferences = { references?: JmGenerationReferenceRecord[] | null }

// Older snapshots predate some list fields. Missing legacy data hydrates to an
// empty list; a present value of the wrong type remains corruption.
export function generationReferencesOf(record: LegacyReferences): readonly JmGenerationReferenceRecord[] {
  const value = record.references
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error('JM 生成参考记录损坏')
  return value
}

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
