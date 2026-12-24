import type { AssetContext } from './asset-kernel.js'
import { draftScope } from './draft-context.js'
import { liveDraftReferences } from './draft-live.js'
import type { DraftRecord } from './draft-records.js'
import { draftDetailView, draftSummaryView } from './draft-views.js'

export async function currentVersionDraftRefs(context: AssetContext, draft: DraftRecord) {
  const scope = draftScope(context)
  const [versions, draftRefs] = await Promise.all([
    context.assetStore.versionsForDraft(draft.id, scope),
    context.assetStore.draftReferencesForDraft(draft.id, scope),
  ])
  const current = versions.find((version) => version.version === draft.currentVersion)
  return {
    currentVersionId: current?.id ?? null,
    draftRefs: current ? draftRefs.filter((entry) => entry.draftVersionId === current.id) : [],
  }
}

export async function draftDetailFor(
  context: AssetContext,
  draft: DraftRecord,
): Promise<Record<string, unknown>> {
  const scope = draftScope(context)
  const [versions, draftRefs, renderRequests] = await Promise.all([
    context.assetStore.versionsForDraft(draft.id, scope),
    context.assetStore.draftReferencesForDraft(draft.id, scope),
    context.assetStore.renderRequestsForDraft(draft.id, scope),
  ])
  const current = versions.find((version) => version.version === draft.currentVersion)
  const currentDraftRefs = current ? draftRefs.filter((entry) => entry.draftVersionId === current.id) : []
  const live = await liveDraftReferences(context, currentDraftRefs)
  return draftDetailView({
    draft,
    versions,
    references: live,
    renderRequests,
    now: new Date(),
  })
}

export async function draftSummaryFor(
  context: AssetContext,
  draft: DraftRecord,
): Promise<Record<string, unknown>> {
  const { draftRefs } = await currentVersionDraftRefs(context, draft)
  const live = await liveDraftReferences(context, draftRefs)
  return draftSummaryView({
    draft,
    versions: [],
    references: live,
    renderRequests: [],
    now: new Date(),
  })
}
