import { randomUUID } from 'node:crypto'
import type { AccessResult } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import { draftContext, draftFail, draftScope, loadDraft } from './draft-context.js'
import { ensureDraftReferencesReady } from './draft-live.js'
import { draftDetailFor } from './draft-ops-common.js'
import { parseDraftRenderBody } from './draft-policy.js'
import { draftAuthorizationActive, renderRequestResponse } from './draft-views.js'
import type { AssetRoute } from './asset-views.js'

function requireActiveAuthorization(
  context: AssetContext,
  draft: Awaited<ReturnType<typeof loadDraft>>,
): void {
  if (!draftAuthorizationActive(draft, new Date())) {
    draftFail(
      'AUTHORIZATION_EXPIRED',
      '授权已过期，播放、下载与发布已暂停，请重新授权',
      409,
      'draft_authorization_expired',
    )
  }
}

function logDraftAction(context: AssetContext, action: string, fields: Record<string, unknown>): void {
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

export async function publishDraft(
  kernel: AssetKernel,
  route: AssetRoute,
  draftId: string,
): Promise<AccessResult> {
  const action = 'draft_publish'
  const context = await draftContext(kernel, route, action, true)
  const draft = await loadDraft(context, draftId)
  requireActiveAuthorization(context, draft)
  const scope = draftScope(context)
  const versions = await context.assetStore.versionsForDraft(draft.id, scope)
  const current = versions.find((version) => version.version === draft.currentVersion)
  const allRefs = await context.assetStore.draftReferencesForDraft(draft.id, scope)
  const refs = current ? allRefs.filter((entry) => entry.draftVersionId === current.id) : []
  await ensureDraftReferencesReady(kernel, context, refs, true)
  const now = new Date()
  const updated = await context.assetStore.publishDraft(draft.id, scope, draft.currentVersion, now, now)
  if (!updated)
    draftFail('DRAFT_VERSION_CONFLICT', '草稿已被更新，请刷新后重试', 409, 'draft_version_conflict')
  logDraftAction(context, action, { draftId: draft.id, version: updated.currentVersion })
  const detail = await draftDetailFor(context, updated)
  return { status: 200, body: { status: 'ok', draft: detail } }
}

export async function requestDraftRender(
  kernel: AssetKernel,
  route: AssetRoute,
  draftId: string,
  body: unknown,
): Promise<AccessResult> {
  const action = 'draft_render'
  const context = await draftContext(kernel, route, action, true)
  const input = kernel.parseBody(parseDraftRenderBody(body), context, action)
  const draft = await loadDraft(context, draftId)
  requireActiveAuthorization(context, draft)
  const scope = draftScope(context)
  const versions = await context.assetStore.versionsForDraft(draft.id, scope)
  const current = versions.find((version) => version.version === draft.currentVersion)
  const allRefs = await context.assetStore.draftReferencesForDraft(draft.id, scope)
  const refs = current ? allRefs.filter((entry) => entry.draftVersionId === current.id) : []
  await ensureDraftReferencesReady(kernel, context, refs, true)
  if (!current)
    draftFail('DRAFT_VERSION_NOT_FOUND', '草稿版本不存在，请刷新后重试', 409, 'draft_version_missing')
  const now = new Date()
  const requestKey = input.requestKey ?? `rr_${randomUUID()}`
  const result = await context.assetStore.createRenderRequest({
    id: `rrq_${randomUUID()}`,
    draftId: draft.id,
    draftVersionId: current.id,
    scope,
    requestKey,
    createdByUserId: context.userId,
    now,
  })
  if (result.created) {
    logDraftAction(context, action, { draftId: draft.id, requestId: result.request.id })
  }
  return {
    status: result.created ? 201 : 200,
    body: {
      status: 'ok',
      renderRequest: renderRequestResponse(result.request, draft.currentVersion),
    },
  }
}
