import { randomUUID } from 'node:crypto'
import type { MigrationDeps } from './adapter-types.ts'
import { personalAssetHolderId } from './adapter-types.ts'
import {
  REMOVABLE_TARGET_KINDS,
  RETAINED_TARGET_REASONS,
  readTargetSnapshot,
  type TargetSnapshot,
} from './engine-target-read.ts'
import type { MigrationLedger } from './ledger.ts'
import {
  ownerNamespaceFor,
  type MigrationCheckReport,
  type MigrationRequest,
  type MigrationRollbackReport,
  type MigrationRollbackTarget,
  type StoredMapping,
} from './types.ts'

type TargetResult = {
  readonly status: 'removed' | 'retained'
  readonly reasonCodes: readonly string[]
  readonly releasedPersonalHolds: number
}

type CreatedTarget = {
  readonly mapping: StoredMapping
  readonly sourceKeys: Set<string>
}

function retained(reasonCodes: readonly string[]): TargetResult {
  return { status: 'retained', reasonCodes, releasedPersonalHolds: 0 }
}

function removed(reasonCodes: readonly string[] = ['ROLLBACK_EVIDENCE_MATCHED']): TargetResult {
  return { status: 'removed', reasonCodes, releasedPersonalHolds: 0 }
}

function uniqueCreated(mappings: readonly StoredMapping[]): Map<string, CreatedTarget> {
  const unique = new Map<string, CreatedTarget>()
  for (const mapping of mappings) {
    if (mapping.status !== 'created') continue
    const key = `${mapping.targetKind}:${mapping.targetId}`
    const current = unique.get(key) ?? { mapping, sourceKeys: new Set<string>() }
    current.sourceKeys.add(mapping.sourceKey)
    unique.set(key, current)
  }
  return unique
}

async function personalDelete(input: {
  targetId: string
  snapshot: TargetSnapshot
  evidenceFingerprint: string
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<TargetResult> {
  const { targetId, snapshot, evidenceFingerprint, request, deps } = input
  if (hasActiveReferences(snapshot)) return retained(['PERSONAL_ASSET_HAS_ACTIVE_REFERENCES'])
  const remover = deps.personalAssets?.removeIfUnchanged
  if (remover === undefined) return retained(['PERSONAL_ASSET_SYNC_LACKS_CAS'])
  const result = await remover({
    scope: {
      userId: request.scope.userId,
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
      workbench: 'ic',
    },
    entryId: targetId,
    expectedFingerprint: evidenceFingerprint,
    now: deps.now?.() ?? new Date(),
    receiptId: `mrb_${randomUUID()}`,
  })
  if (!result.removed) return retained(['PERSONAL_ASSET_DELETE_NOT_CONFIRMED'])
  if (!hasAssetVersion(snapshot)) return removed()
  try {
    await releasePersonalHold({ targetId, snapshot, request, deps })
  } catch {
    return retained(['PERSONAL_HOLD_RELEASE_FAILED'])
  }
  return { status: 'removed', reasonCodes: ['ROLLBACK_EVIDENCE_MATCHED'], releasedPersonalHolds: 1 }
}

function hasActiveReferences(snapshot: TargetSnapshot): boolean {
  return (snapshot.activeReferences ?? 0) > 0
}

function hasAssetVersion(
  snapshot: TargetSnapshot,
): snapshot is TargetSnapshot & { readonly assetVersionId: string } {
  return typeof snapshot.assetVersionId === 'string'
}

async function releasePersonalHold(input: {
  targetId: string
  snapshot: TargetSnapshot
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<void> {
  const { targetId, snapshot, request, deps } = input
  if (!hasAssetVersion(snapshot)) return
  await deps.platform.releaseHold(
    { ownerNamespace: ownerNamespaceFor(request.scope, 'ic'), actorId: request.scope.userId },
    snapshot.assetVersionId,
    personalAssetHolderId(targetId),
  )
}

async function standardDelete(input: {
  targetKind: string
  targetId: string
  snapshot: TargetSnapshot
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<TargetResult> {
  const { targetKind, targetId, snapshot, request, deps } = input
  if (targetKind === 'canvas_project') {
    if (deps.canvas === undefined) return retained(['ROLLBACK_STORE_UNAVAILABLE'])
    await deps.canvas.softDelete({
      scope: {
        workspaceId: request.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
        workbench: 'ic',
      },
      projectId: targetId,
      expectedVersion: snapshot.version!,
    })
    return removed()
  }
  if (targetKind === 'prompt') {
    if (deps.prompts === undefined) return retained(['ROLLBACK_STORE_UNAVAILABLE'])
    await deps.prompts.deletePrompt({
      scope: {
        workspaceId: request.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
        workbench: 'ic',
        canManage: true,
      },
      promptId: targetId,
      expectedVersion: snapshot.version!,
    })
    return removed()
  }
  if (targetKind === 'jm_library') {
    if (deps.jm === undefined) return retained(['ROLLBACK_STORE_UNAVAILABLE'])
    await deps.jm.deleteLibrary(
      targetId,
      {
        workspaceId: request.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
        workbench: 'jm',
      },
      request.scope.userId,
      deps.now?.() ?? new Date(),
    )
    return removed()
  }
  return retained(['TARGET_POLICY_RETAINED'])
}

async function evaluateRemovable(input: {
  mapping: StoredMapping
  request: MigrationRequest
  deps: MigrationDeps
  ledger: MigrationLedger
  batchId: string
}): Promise<TargetResult> {
  const { mapping, request, deps, ledger, batchId } = input
  if (!REMOVABLE_TARGET_KINDS.has(mapping.targetKind))
    return retained(RETAINED_TARGET_REASONS[mapping.targetKind] ?? ['TARGET_POLICY_RETAINED'])
  const evidence = ledger.targetEvidence(batchId, mapping.targetKind, mapping.targetId)
  if (evidence === null) return retained(['ROLLBACK_EVIDENCE_MISSING'])
  const snapshot = await readTargetSnapshot({
    targetKind: mapping.targetKind,
    targetId: mapping.targetId,
    request,
    deps,
  }).catch(() => null)
  if (snapshot === null) return retained(['ROLLBACK_TARGET_UNAVAILABLE'])
  if (snapshot.fingerprint !== evidence.fingerprint) return retained(['TARGET_MODIFIED_AFTER_MIGRATION'])
  try {
    if (mapping.targetKind === 'personal_asset') {
      return await personalDelete({
        targetId: mapping.targetId,
        snapshot,
        evidenceFingerprint: evidence.fingerprint,
        request,
        deps,
      })
    }
    if (snapshot.version === null && mapping.targetKind !== 'jm_library')
      return retained(['ROLLBACK_VERSION_MISSING'])
    return await standardDelete({
      targetKind: mapping.targetKind,
      targetId: mapping.targetId,
      snapshot,
      request,
      deps,
    })
  } catch {
    return retained(['ROLLBACK_DELETE_FAILED'])
  }
}

function rollbackTargetOf(input: {
  mapping: StoredMapping
  sourceKeys: ReadonlySet<string>
  status: 'removed' | 'retained'
  reasonCodes: readonly string[]
}): MigrationRollbackTarget {
  return {
    kind: input.mapping.targetKind,
    id: input.mapping.targetId,
    status: input.status,
    reasonCodes: input.reasonCodes,
    sourceKeys: [...input.sourceKeys].sort(),
  }
}

function holdCheck(input: {
  holdsAfter: number
  holdsBefore: number
  expectedHoldsAfter: number
  retained: number
  released: number
  releasedPersonalHolds: number
  hasPersonalAssetMappings: boolean
}): MigrationCheckReport {
  const { retained, released, releasedPersonalHolds, hasPersonalAssetMappings } = input
  const expectedReleased =
    retained === 0 ? (hasPersonalAssetMappings ? releasedPersonalHolds : input.holdsBefore) : 0
  return {
    id: 'rollback_objects_released',
    status: retained === 0 ? (released === expectedReleased ? 'passed' : 'failed') : 'skipped',
    expected: expectedReleased,
    actual: released,
    detail:
      retained === 0
        ? hasPersonalAssetMappings
          ? 'only holds attached to successfully deleted personal entries released'
          : 'batch-scoped local object holds released'
        : 'skipped: retained targets keep their batch holds',
  }
}

function rollbackChecks(input: {
  uniqueSize: number
  removed: number
  retained: number
  holdsBefore: number
  holdsAfter: number
  expectedHoldsAfter: number
  released: number
  releasedPersonalHolds: number
  hasPersonalAssetMappings: boolean
}): MigrationCheckReport[] {
  const { uniqueSize, removed, retained, holdsAfter, expectedHoldsAfter, released } = input
  const hasPersonal = input.hasPersonalAssetMappings
  return [
    {
      id: 'rollback_targets_removed',
      status: removed + retained === uniqueSize ? 'passed' : 'failed',
      expected: uniqueSize,
      actual: removed,
      detail: `removed ${removed}; retained ${retained} with explicit reasons`,
    },
    {
      id: 'rollback_holds_preserved',
      status: holdsAfter === expectedHoldsAfter ? 'passed' : 'failed',
      expected: expectedHoldsAfter,
      actual: holdsAfter,
      detail:
        retained === 0
          ? hasPersonal
            ? 'personal asset holds released only for deleted entries'
            : 'no retained targets; batch holds released'
          : 'retained targets keep their holds; deleted personal entries release only their own holds',
    },
    holdCheck({ ...input, holdsAfter, released }),
    {
      id: 'rollback_targets_retained',
      status: retained === 0 ? 'skipped' : 'passed',
      expected: null,
      actual: retained,
      detail: 'retained targets and reasons recorded explicitly',
    },
  ]
}

function expectedHoldsAfter(input: {
  retained: number
  holdsBefore: number
  releasedPersonalHolds: number
  hasPersonalAssetMappings: boolean
}): number {
  if (input.retained === 0 && !input.hasPersonalAssetMappings) return 0
  return Math.max(0, input.holdsBefore - input.releasedPersonalHolds)
}

async function rollbackTarget(input: {
  mapping: StoredMapping
  request: MigrationRequest
  deps: MigrationDeps
  ledger: MigrationLedger
  batchId: string
}): Promise<TargetResult> {
  const { mapping, request, deps, ledger, batchId } = input
  const prior = ledger.rollbackResult(batchId, mapping.targetKind, mapping.targetId)
  if (prior !== null) {
    return { status: prior.status, reasonCodes: prior.reasonCodes, releasedPersonalHolds: 0 }
  }
  const result = await evaluateRemovable({ mapping, request, deps, ledger, batchId })
  ledger.recordRollbackResult({
    batchId,
    targetKind: mapping.targetKind,
    targetId: mapping.targetId,
    status: result.status,
    reasonCodes: result.reasonCodes,
  })
  return result
}

async function rollbackTargets(input: {
  ledger: MigrationLedger
  batchId: string
  request: MigrationRequest
  deps: MigrationDeps
  unique: ReadonlyMap<string, CreatedTarget>
}): Promise<{
  removed: number
  retained: number
  releasedPersonalHolds: number
  targets: MigrationRollbackTarget[]
}> {
  const { ledger, batchId, request, deps, unique } = input
  let removedCount = 0
  let retainedCount = 0
  let releasedPersonalHolds = 0
  const targets: MigrationRollbackTarget[] = []
  for (const { mapping, sourceKeys } of unique.values()) {
    const result = await rollbackTarget({ mapping, request, deps, ledger, batchId })
    releasedPersonalHolds += result.releasedPersonalHolds
    if (result.status === 'removed') removedCount += 1
    else retainedCount += 1
    targets.push(rollbackTargetOf({ mapping, sourceKeys, ...result }))
  }
  return { removed: removedCount, retained: retainedCount, releasedPersonalHolds, targets }
}

export async function rollbackBatch(input: {
  ledger: MigrationLedger
  batchId: string
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<{ checks: MigrationCheckReport[]; rollback: MigrationRollbackReport }> {
  const { ledger, batchId, request, deps } = input
  const allMappings = ledger.listMappings(batchId)
  const unique = uniqueCreated(allMappings)
  const hasPersonalAssetMappings = allMappings.some((mapping) => mapping.targetKind === 'personal_asset')
  const holdsBefore = deps.platform.batchHoldCount(batchId)
  const result = await rollbackTargets({ ledger, batchId, request, deps, unique })
  const removedCount = result.removed
  const retainedCount = result.retained
  const releasedPersonalHolds = result.releasedPersonalHolds
  const releasedBatchHolds =
    retainedCount === 0 && !hasPersonalAssetMappings ? deps.platform.releaseBatchHolds(batchId) : 0
  const released = releasedBatchHolds + releasedPersonalHolds
  const holdsAfter = deps.platform.batchHoldCount(batchId)
  const expected = expectedHoldsAfter({
    retained: retainedCount,
    holdsBefore,
    releasedPersonalHolds,
    hasPersonalAssetMappings,
  })
  ledger.setBatchStatus(batchId, 'rolled_back')
  ledger.audit({
    batchId,
    event: 'batch_rolled_back',
    sourceKey: null,
    detail: { removed: removedCount, retained: retainedCount, released, holdsBefore, holdsAfter },
  })
  return {
    rollback: {
      removed: removedCount,
      retained: retainedCount,
      releasedObjects: released,
      retainedHolds: holdsAfter,
      targets: result.targets,
    },
    checks: rollbackChecks({
      uniqueSize: unique.size,
      removed: removedCount,
      retained: retainedCount,
      holdsBefore,
      holdsAfter,
      expectedHoldsAfter: expected,
      released,
      releasedPersonalHolds,
      hasPersonalAssetMappings,
    }),
  }
}
