import { accessFail, AccessError, type AccessResult } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import { draftContext, draftFail, loadDraft } from './draft-context.js'
import { liveDraftReferences, markNeedsReselect, type DraftLiveReference } from './draft-live.js'
import { currentVersionDraftRefs } from './draft-ops-common.js'
import { parseDraftGrantBody } from './draft-policy.js'
import { draftAuthorizationActive } from './draft-views.js'
import type { AssetRoute } from './asset-views.js'
import type { DraftReferenceRecord } from './draft-records.js'

function requireActiveAuthorization(
  context: AssetContext,
  draft: Awaited<ReturnType<typeof loadDraft>>,
): void {
  if (!draftAuthorizationActive(draft, new Date())) {
    draftFail(
      'AUTHORIZATION_EXPIRED',
      '授权已过期，播放和下载已暂停，请重新授权',
      409,
      'draft_authorization_expired',
    )
  }
}

function referenceUnavailable(state: string): never {
  if (state === 'pending_hold') {
    draftFail(
      'REFERENCE_PENDING_CONFIRMATION',
      '引用待确认，请等待中台恢复补登后再播放或下载',
      409,
      'draft_reference_pending',
    )
  }
  draftFail(
    'REFERENCE_NEEDS_RESELECT',
    '素材不可用或权限变化，请重新选择素材后保存新版本',
    409,
    'draft_reference_needs_reselect',
  )
}

async function selectGrantReference(
  context: AssetContext,
  draftId: string,
  referenceId: string,
): Promise<DraftReferenceRecord> {
  const draft = await loadDraft(context, draftId)
  requireActiveAuthorization(context, draft)
  const { draftRefs } = await currentVersionDraftRefs(context, draft)
  const selected = draftRefs.find((entry) => entry.referenceId === referenceId)
  if (!selected) {
    draftFail('DRAFT_REFERENCE_NOT_FOUND', '草稿引用不存在或无权访问', 404, 'draft_reference_not_found')
  }
  return selected
}

async function activeGrantEntry(
  context: AssetContext,
  reference: DraftReferenceRecord,
): Promise<DraftLiveReference & { live: NonNullable<DraftLiveReference['live']> }> {
  const [entry] = await liveDraftReferences(context, [reference])
  if (!entry || entry.state !== 'active' || !entry.live) referenceUnavailable(entry?.state ?? 'released')
  return { ...entry, live: entry.live }
}

async function readGrantFor(
  kernel: AssetKernel,
  context: AssetContext,
  entry: DraftLiveReference,
  purpose: 'preview' | 'transfer',
) {
  try {
    const grant = await context.platform.issueReadGrant(
      kernel.caller(context),
      entry.live!.platformVersionId,
      purpose,
    )
    if (!grant.url || !grant.method || !grant.expiresAt) {
      accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_invalid')
    }
    return grant
  } catch (error) {
    if (error instanceof AccessError && error.code === 'ASSET_VERSION_UNAVAILABLE') {
      await markNeedsReselect(context, entry)
      referenceUnavailable('needs_reselect')
    }
    throw error
  }
}

function auditGrant(
  context: AssetContext,
  draftId: string,
  referenceId: string,
  action: string,
  purpose: 'preview' | 'transfer',
): void {
  console.log(
    JSON.stringify({
      event: 'drafts.audit',
      outcome: 'ok',
      action,
      userId: context.userId,
      workspaceId: context.workspace.id,
      workbench: context.entitlement.workbench,
      projectId: context.project.id,
      draftId,
      referenceId,
      purpose,
    }),
  )
}

export async function issueDraftGrant(
  kernel: AssetKernel,
  route: AssetRoute,
  draftId: string,
  body: unknown,
  purpose: 'preview' | 'transfer',
): Promise<AccessResult> {
  const action = purpose === 'preview' ? 'draft_playback_grant' : 'draft_download_grant'
  const context = await draftContext(kernel, route, action, false)
  const input = kernel.parseBody(parseDraftGrantBody(body), context, action)
  const reference = await selectGrantReference(context, draftId, input.referenceId)
  const entry = await activeGrantEntry(context, reference)
  const grant = await readGrantFor(kernel, context, entry, purpose)
  auditGrant(context, draftId, input.referenceId, action, purpose)
  return {
    status: 201,
    body: {
      status: 'ok',
      grant: {
        referenceId: input.referenceId,
        url: grant.url,
        method: grant.method,
        expiresAt: grant.expiresAt,
        purpose: grant.purpose,
        versionId: grant.versionId,
      },
    },
  }
}
