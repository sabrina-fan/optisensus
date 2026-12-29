import type { MigrationDeps } from './adapter-types.ts'
import { readTargetSnapshot } from './engine-target-read.ts'
import type { MigrationLedger } from './ledger.ts'
import { ownerNamespaceFor, type MigrationRequest, type StoredMapping } from './types.ts'

type Batch = {
  deps: MigrationDeps
  request: MigrationRequest
  ledger: MigrationLedger
  batchId: string
}

// 批内任务和默认设置只能解释已知引用，不能证明没有其他项目、历史或并发引用。
async function knownReferences({ deps, request }: Batch, mappings: readonly StoredMapping[]) {
  const store = deps.jm
  if (!store) return null
  const scope = {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
    workbench: 'jm' as const,
  }
  const settings = await store.settingsFor(scope)
  const linked = new Set<string>()
  const ids = new Set(mappings.filter((row) => row.targetKind === 'jm_task').map((row) => row.targetId))
  for (const id of ids) {
    const task = await store.taskByIdInWorkspace(id, scope)
    if (!task) continue
    if (task.libraryId) linked.add(task.libraryId)
    const media = await store.taskMediaFor(id, { ...scope, projectId: task.projectId })
    for (const item of media) linked.add(item.sourceLibraryId)
  }
  return { defaultId: settings?.defaultLibraryId, linked }
}

async function evidenceReason(batch: Batch, targetId: string) {
  const targetKind = 'jm_library'
  const evidence = batch.ledger.targetEvidence(batch.batchId, targetKind, targetId)
  if (!evidence) return 'ROLLBACK_EVIDENCE_MISSING'
  const snapshot = await readTargetSnapshot({
    targetKind,
    targetId,
    request: batch.request,
    deps: batch.deps,
  }).catch(() => null)
  if (!snapshot) return 'ROLLBACK_TARGET_UNAVAILABLE'
  return snapshot.fingerprint === evidence.fingerprint ? null : 'TARGET_MODIFIED_AFTER_MIGRATION'
}

export function jmLibraryRetention(batch: Batch, mappings: readonly StoredMapping[]) {
  let references: ReturnType<typeof knownReferences> | undefined
  return async (targetId: string) => {
    const reason = await evidenceReason(batch, targetId)
    const reasons = reason ? [reason] : []
    references ??= knownReferences(batch, mappings).catch(() => null)
    const known = await references
    if (!known) reasons.push('JM_LIBRARY_REFERENCES_UNAVAILABLE')
    if (known?.defaultId === targetId) reasons.push('JM_LIBRARY_IS_DEFAULT')
    if (known?.linked.has(targetId)) reasons.push('JM_LIBRARY_HAS_TASK_REFERENCES')
    reasons.push('JM_LIBRARY_NO_ATOMIC_DELETE')
    return reasons
  }
}
