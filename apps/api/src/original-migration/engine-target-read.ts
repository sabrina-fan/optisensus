import type { AdapterResult, MigrationDeps } from './adapter-types.ts'
import type { CatalogUnit } from './catalog-types.ts'
import { unitDigest } from './engine-batch.ts'
import type { MigrationLedger } from './ledger.ts'
import { ownerNamespaceFor, type MigrationRequest } from './types.ts'
import { digestJson } from './util.ts'

export const REMOVABLE_TARGET_KINDS = new Set(['canvas_project', 'prompt', 'personal_asset'])
// 素材库只留创建证据，用于报告后改，不能执行迁移删除。
const EVIDENCE_TARGET_KINDS = new Set([...REMOVABLE_TARGET_KINDS, 'jm_library'])

export const RETAINED_TARGET_REASONS: Readonly<Record<string, readonly string[]>> = {
  cy_studio_import: ['CY_STUDIO_IMPORT_HAS_NO_DELETE', 'IMPORT_RECORD_RETAINED'],
}

export type TargetSnapshot = {
  readonly fingerprint: string
  readonly version: number | null
  readonly activeReferences?: number
  readonly assetVersionId?: string | null
}

async function canvasSnapshot(
  deps: MigrationDeps,
  request: MigrationRequest,
  targetId: string,
): Promise<TargetSnapshot | null> {
  if (deps.canvas === undefined) return null
  const project = await deps.canvas.open({
    scope: {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
      workbench: 'ic',
    },
    projectId: targetId,
  })
  return {
    version: project.version,
    fingerprint: digestJson({
      id: project.id,
      name: project.name,
      version: project.version,
      status: project.status,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      deletedAt: project.deletedAt,
      document: project.document,
    }),
  }
}

async function promptSnapshot(
  deps: MigrationDeps,
  request: MigrationRequest,
  targetId: string,
): Promise<TargetSnapshot | null> {
  if (deps.prompts === undefined) return null
  const prompt = await deps.prompts.getPrompt({
    scope: {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
      workbench: 'ic',
      canManage: true,
    },
    promptId: targetId,
  })
  return {
    version: prompt.version,
    fingerprint: digestJson({
      id: prompt.id,
      title: prompt.title,
      promptText: prompt.promptText,
      categoryCode: prompt.categoryCode,
      tags: prompt.tags,
      coverUrl: prompt.coverUrl,
      sourceKind: prompt.sourceKind,
      externalKey: prompt.externalKey,
      locallyEdited: prompt.locallyEdited,
      version: prompt.version,
      createdAt: prompt.createdAt,
      updatedAt: prompt.updatedAt,
    }),
  }
}

async function jmLibrarySnapshot(
  deps: MigrationDeps,
  request: MigrationRequest,
  targetId: string,
): Promise<TargetSnapshot | null> {
  if (deps.jm === undefined) return null
  const library = await deps.jm.libraryById(targetId, {
    workspaceId: request.scope.workspaceId,
    ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
    workbench: 'jm',
  })
  if (library === null) return null
  return {
    version: null,
    fingerprint: digestJson({
      id: library.id,
      workspaceId: library.workspaceId,
      ownerNamespace: library.ownerNamespace,
      workbench: library.workbench,
      name: library.name,
      purpose: library.purpose,
      authorization: library.authorization,
      assetRevision: library.assetRevision,
      status: library.status,
      createdByUserId: library.createdByUserId,
      createdAt: library.createdAt,
      updatedAt: library.updatedAt,
    }),
  }
}

async function personalAssetSnapshot(
  deps: MigrationDeps,
  request: MigrationRequest,
  targetId: string,
): Promise<TargetSnapshot | null> {
  if (deps.personalAssets === undefined) return null
  const entry = await deps.personalAssets.entry(
    {
      userId: request.scope.userId,
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
      workbench: 'ic',
    },
    targetId,
  )
  if (entry === null) return null
  return {
    version: null,
    activeReferences: entry.references.filter((reference) => reference.state === 'active').length,
    assetVersionId: entry.assetVersionId,
    fingerprint: digestJson({
      id: entry.id,
      kind: entry.kind,
      title: entry.title,
      content: entry.content,
      assetVersionId: entry.assetVersionId,
      tags: entry.tags,
      category: entry.category,
      source: entry.source,
      metadata: entry.metadata,
      status: entry.status,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      deletedAt: entry.deletedAt,
      file: entry.file,
      references: entry.references,
    }),
  }
}

export async function readTargetSnapshot(input: {
  targetKind: string
  targetId: string
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<TargetSnapshot | null> {
  const { targetKind, targetId, request, deps } = input
  if (targetKind === 'canvas_project') return canvasSnapshot(deps, request, targetId)
  if (targetKind === 'prompt') return promptSnapshot(deps, request, targetId)
  if (targetKind === 'jm_library') return jmLibrarySnapshot(deps, request, targetId)
  if (targetKind === 'personal_asset') return personalAssetSnapshot(deps, request, targetId)
  return null
}

async function recordMappingEvidence(input: {
  ledger: MigrationLedger
  batchId: string
  unit: CatalogUnit
  mapping: AdapterResult['mappings'][number]
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<void> {
  const { ledger, batchId, unit, mapping, request, deps } = input
  try {
    const snapshot = await readTargetSnapshot({
      targetKind: mapping.targetKind,
      targetId: mapping.targetId,
      request,
      deps,
    })
    if (snapshot === null) return
    const source = unit.files.find((file) => file.sourceKey === mapping.sourceKey)
    ledger.recordTargetEvidence({
      batchId,
      targetKind: mapping.targetKind,
      targetId: mapping.targetId,
      fingerprint: snapshot.fingerprint,
      sourceDigest: source?.digest ?? unitDigest(unit),
      capturedAt: (deps.now?.() ?? new Date()).toISOString(),
    })
  } catch {
    // Evidence capture is conservative: a missing snapshot makes rollback retain the target.
  }
}

export async function recordRollbackEvidence(input: {
  ledger: MigrationLedger
  batchId: string
  unit: CatalogUnit
  result: AdapterResult
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<void> {
  const { ledger, batchId, unit, result, request, deps } = input
  const seen = new Set<string>()
  for (const mapping of result.mappings) {
    if (mapping.status !== 'created' || !EVIDENCE_TARGET_KINDS.has(mapping.targetKind)) continue
    const key = `${mapping.targetKind}:${mapping.targetId}`
    if (seen.has(key)) continue
    seen.add(key)
    await recordMappingEvidence({ ledger, batchId, unit, mapping, request, deps })
  }
}
