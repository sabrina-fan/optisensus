import { taskMoney } from './money.ts'
import type { JmFinalCompositionRecord } from './composition-types.js'
import type { JmTaskReferenceRecord } from './reference-types.js'
import type { JmSegmentVersionRecord } from './segment-types.js'
import {
  safeBudgetRequests,
  safePromptHistory,
  safeReference,
  safeTaskMedia,
  safeSegmentSnapshot,
  type SafeTaskMediaView,
} from './round-views.js'
import type { JmJsonObject, JmTaskMediaRecord, JmTaskRecord } from './types.js'

export type RoundSnapshotInput = {
  task: JmTaskRecord
  media: readonly JmTaskMediaRecord[]
  activeVersions: readonly JmSegmentVersionRecord[]
  composition: JmFinalCompositionRecord | null
  references: readonly JmTaskReferenceRecord[]
  nowIso: string
}

function mediaPair(media: readonly JmTaskMediaRecord[]): {
  person: SafeTaskMediaView | null
  voice: SafeTaskMediaView | null
} {
  const find = (role: 'person' | 'voice') => {
    const entry = media.find((item) => item.role === role)
    return entry === undefined ? null : safeTaskMedia(entry)
  }
  return { person: find('person'), voice: find('voice') }
}

function activeVersionRows(versions: readonly JmSegmentVersionRecord[]) {
  return versions
    .filter((version) => version.isActive)
    .sort((left, right) => left.segmentIndex - right.segmentIndex)
    .map((version) => ({
      index: version.segmentIndex,
      platform_version_id: version.platformVersionId,
      holder_id: version.holderId,
      file_name: version.fileName,
      content_type: version.contentType,
      byte_size: version.byteSize,
      sha256: version.sha256,
      version_number: version.versionNumber,
    }))
}

function roundStatusOf(task: JmTaskRecord): string {
  const allComplete =
    task.segments.length > 0 &&
    task.segments.every((segment) => {
      const file = segment.file
      const hasFile = file !== undefined && file !== null && file !== false && file !== '' && file !== 0
      return segment.status === 'complete' || hasFile
    })
  return allComplete ? 'complete' : 'draft'
}

function roundAuthorizedOf(task: JmTaskRecord): boolean {
  return task.spent > 0 || task.budgetRequests.length > 0
}

export function buildRoundSnapshot(input: RoundSnapshotInput): JmJsonObject {
  const { task } = input
  return {
    kind: task.kind,
    name: task.name,
    status: roundStatusOf(task),
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    duration_source: task.durationSource,
    expected_seconds: task.expectedSeconds,
    shooting_mode: task.shootingMode,
    wardrobe: task.wardrobe,
    budget: task.budget,
    ...taskMoney(task),
    credit_budget: task.creditBudget ?? null,
    spent: task.spent,
    authorized: roundAuthorizedOf(task),
    library_name: task.libraryName,
    segments: safeSegmentSnapshot(task.segments),
    prompt_history: safePromptHistory(task.promptHistory),
    references: input.references.map(safeReference),
    media: mediaPair(input.media),
    budget_requests: safeBudgetRequests(task.budgetRequests),
    segment_versions: activeVersionRows(input.activeVersions),
    output:
      input.composition === null
        ? null
        : {
            composition_id: input.composition.id,
            version_number: input.composition.versionNumber,
            file_name: input.composition.fileName,
            content_type: input.composition.contentType,
            byte_size: input.composition.byteSize,
            sha256: input.composition.sha256,
            platform_version_id: input.composition.platformVersionId,
            holder_id: input.composition.holderId,
            created_at: input.composition.createdAt,
          },
    archived_at: input.nowIso,
  } as JmJsonObject
}

export function roundOutputOf(composition: JmFinalCompositionRecord | null) {
  if (composition === null) return null
  return {
    composition_id: composition.id,
    version_number: composition.versionNumber,
    file_name: composition.fileName,
    content_type: composition.contentType,
    byte_size: composition.byteSize,
    sha256: composition.sha256,
    platform_version_id: composition.platformVersionId,
    holder_id: composition.holderId,
    created_at: composition.createdAt,
  }
}
