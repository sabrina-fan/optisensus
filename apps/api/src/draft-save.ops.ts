import { randomUUID } from 'node:crypto'
import type { AccessResult } from './access-policy.js'
import type { AssetKernel, AssetContext } from './asset-kernel.js'
import { parseDraftSaveBody } from './draft-policy.js'
import { draftAuthorizationTtlMs, draftContext, draftFail, draftScope, loadDraft } from './draft-context.js'
import { DraftStoreConflictError } from './draft-store.js'
import { buildDraftReferenceRows, resolveDraftReferences } from './draft-reference-resolve.js'
import { draftDetailFor } from './draft-ops-common.js'
import type { DraftRecord, DraftVersionRecord } from './draft-records.js'
import type { AssetRoute } from './asset-views.js'

function logDraft(context: AssetContext, action: string, fields: Record<string, unknown>): void {
  console.log(
    JSON.stringify({
      event: 'drafts.audit',
      outcome: 'ok',
      action,
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      projectId: context.project.id,
      ...fields,
    }),
  )
}

export async function createDraft(
  kernel: AssetKernel,
  route: AssetRoute,
  body: unknown,
): Promise<AccessResult> {
  const action = 'draft_create'
  const context = await draftContext(kernel, route, action, true)
  const input = kernel.parseBody(parseDraftSaveBody(body), context, action)
  const references = await resolveDraftReferences(kernel, context, input.references, action)
  const now = new Date()
  const draftId = `drf_${randomUUID()}`
  const versionId = `drv_${randomUUID()}`
  const draft: DraftRecord = {
    id: draftId,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    workbench: context.entitlement.workbench,
    projectId: context.project.id,
    title: input.title,
    currentVersion: 1,
    publishedVersion: null,
    publishedAt: null,
    authorizationState: 'active',
    authorizationExpiresAt: new Date(now.getTime() + draftAuthorizationTtlMs()).toISOString(),
    createdByUserId: context.userId,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
  const version: DraftVersionRecord = {
    id: versionId,
    draftId,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    workbench: context.entitlement.workbench,
    projectId: context.project.id,
    version: 1,
    title: input.title,
    text: input.text,
    createdByUserId: context.userId,
    createdAt: now.toISOString(),
  }
  const draftRefs = buildDraftReferenceRows(context, draftId, versionId, references)
  const created = await context.assetStore.createDraftBundle({
    draft,
    version,
    references: draftRefs,
  })
  logDraft(context, action, { draftId: created.id, referenceCount: references.length })
  const detail = await draftDetailFor(context, created)
  return { status: 201, body: { status: 'ok', draft: detail } }
}

export async function saveDraftVersion(
  kernel: AssetKernel,
  route: AssetRoute,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'draft_save_version'
  const context = await draftContext(kernel, route, action, true)
  const input = kernel.parseBody(parseDraftSaveBody(body), context, action)
  const draft = await loadDraft(context, draftId)
  const references = await resolveDraftReferences(kernel, context, input.references, action)
  const now = new Date()
  const versionNumber = draft.currentVersion + 1
  const versionId = `drv_${randomUUID()}`
  const nextVersion: DraftVersionRecord = {
    id: versionId,
    draftId: draft.id,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    workbench: context.entitlement.workbench,
    projectId: context.project.id,
    version: versionNumber,
    title: input.title,
    text: input.text,
    createdByUserId: context.userId,
    createdAt: now.toISOString(),
  }
  const draftRefs = buildDraftReferenceRows(context, draft.id, versionId, references)
  try {
    const updated = await context.assetStore.appendDraftVersion({
      draftId: draft.id,
      scope: draftScope(context),
      expectedCurrentVersion: draft.currentVersion,
      title: input.title,
      version: nextVersion,
      references: draftRefs,
      now,
    })
    logDraft(context, action, { draftId: draft.id, version: updated.currentVersion })
    const detail = await draftDetailFor(context, updated)
    return { status: 201, body: { status: 'ok', draft: detail } }
  } catch (error) {
    if (error instanceof DraftStoreConflictError) {
      draftFail('DRAFT_VERSION_CONFLICT', '草稿已被更新，请刷新后重试', 409, 'draft_version_conflict')
    }
    throw error
  }
}

export async function reconcileDraft(
  kernel: AssetKernel,
  route: AssetRoute,
  draftId: string,
): Promise<AccessResult> {
  const action = 'draft_reconcile'
  const context = await draftContext(kernel, route, action, true)
  const draft = await loadDraft(context, draftId)
  const outbox = await kernel.drainOutbox(context)
  const reloaded = await loadDraft(context, draft.id)
  const detail = await draftDetailFor(context, reloaded)
  logDraft(context, action, { draftId: draft.id, ...outbox })
  return { status: 200, body: { status: 'ok', outbox, draft: detail } }
}

export async function reauthorizeDraft(
  kernel: AssetKernel,
  route: AssetRoute,
  draftId: string,
): Promise<AccessResult> {
  const action = 'draft_reauthorize'
  const context = await draftContext(kernel, route, action, true)
  const draft = await loadDraft(context, draftId)
  const now = new Date()
  const expiresAt = new Date(now.getTime() + draftAuthorizationTtlMs())
  const updated = await context.assetStore.updateDraftAuthorization(
    draft.id,
    draftScope(context),
    expiresAt,
    now,
  )
  if (!updated) draftFail('DRAFT_NOT_FOUND', '草稿不存在或无权访问', 404, 'draft_not_found')
  logDraft(context, action, { draftId: draft.id, expiresAt: expiresAt.toISOString() })
  const detail = await draftDetailFor(context, updated)
  return { status: 200, body: { status: 'ok', draft: detail } }
}
