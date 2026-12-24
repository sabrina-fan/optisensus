import { accessFail, type AccessResult } from './access-policy.js'
import type { AssetKernel } from './asset-kernel.js'
import { draftContext, draftScope } from './draft-context.js'
import { draftDetailFor, draftSummaryFor } from './draft-ops-common.js'
import { loadDraft } from './draft-context.js'
import type { AssetRoute } from './asset-views.js'

export async function listDrafts(kernel: AssetKernel, route: AssetRoute): Promise<AccessResult> {
  const action = 'draft_list'
  const context = await draftContext(kernel, route, action, false)
  const drafts = await context.assetStore.listDrafts(draftScope(context))
  const views: Record<string, unknown>[] = []
  for (const draft of drafts) views.push(await draftSummaryFor(context, draft))
  return { status: 200, body: { status: 'ok', drafts: views } }
}

export async function getDraft(
  kernel: AssetKernel,
  route: AssetRoute,
  draftId: string,
): Promise<AccessResult> {
  const action = 'draft_read'
  const context = await draftContext(kernel, route, action, false)
  if (typeof draftId !== 'string' || draftId.length === 0) {
    accessFail('DRAFT_NOT_FOUND', '草稿不存在或无权访问', 404, 'draft_not_found')
  }
  const draft = await loadDraft(context, draftId)
  const detail = await draftDetailFor(context, draft)
  return { status: 200, body: { status: 'ok', draft: detail } }
}
