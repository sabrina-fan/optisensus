import type { ModelCapabilityView } from './mp-005-views.js'
import {
  CREATION_MODES,
  LAYOUT_NAMES,
  listCreationStyles,
  MAX_CREATION_STYLES,
} from './books/creation-styles.js'
import { creationSourceOf } from './books/creation-follow.js'
import type {
  CreationPlan,
  CreationRunRecord,
  CreationSourceSnapshot,
  CreationStyleUse,
} from './books/creation-types.js'
import type { StudioDraft } from './books/studio-types.js'

export const SOURCE_UNAVAILABLE_REASON = '这条历史成片缺少可用分镜或已移除，无法延续，请重新选择本书成片。'

export type CatalogSourceView = CreationSourceSnapshot & {
  draftTitle: string
  file: string
  created: string
  duration: number
  frames: number
  fps: number
  sha256: string
}

export type UnavailableSourceView = {
  exportId: string
  draftId: string
  draftTitle: string
  title: string
  file: string
  reason: string
}

export type FreeModelView = {
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  configVersion: number
  capabilities: string[]
  available: boolean
  unavailableReason: string | null
  authorization: {
    state: string
    authorized: boolean
    expiresAt: string | null
  }
}

export function creationRunView(run: CreationRunRecord): Record<string, unknown> {
  return {
    id: run.id,
    bookId: run.bookId,
    draftId: run.draftId,
    kind: run.kind,
    mode: run.mode,
    status: run.status,
    batchId: run.batchId,
    batchIndex: run.batchIndex,
    request: run.request,
    plan: run.plan,
    model: run.model,
    billing: run.billing,
    confirmation: run.confirmation,
    render: run.render,
    styleId: run.styleId,
    layoutOption: run.layoutOption,
    sourceExportId: run.sourceExportId,
    draftExportId: run.draftExportId,
    errorCode: run.errorCode,
    createdByUserId: run.createdByUserId,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
    version: run.version,
  }
}

export function planRecordOf(plan: CreationPlan): Record<string, unknown> {
  const record: Record<string, unknown> = {
    mode: plan.mode,
    styleId: plan.styleId,
    styleName: plan.styleName,
    layout: plan.layout,
    layoutName: plan.layoutName,
    reason: plan.reason,
    seed: plan.seed,
    request: { ...plan.request },
  }
  if (plan.brief !== undefined) record.brief = plan.brief
  if (plan.styleIds !== undefined) record.styleIds = [...plan.styleIds]
  if (plan.batchId !== undefined) record.batchId = plan.batchId
  if (plan.batchIndex !== undefined) record.batchIndex = plan.batchIndex
  if (plan.source !== undefined) record.source = plan.source
  if (plan.ranking !== undefined) record.ranking = plan.ranking.map((entry) => ({ ...entry }))
  return record
}

export function planView(
  plan: CreationPlan,
  extra: {
    bookId: string
    draftId: string
    model?: FreeModelView
    billing?: Record<string, unknown>
  },
): Record<string, unknown> {
  return {
    ...planRecordOf(plan),
    bookId: extra.bookId,
    draftId: extra.draftId,
    ...(extra.model === undefined ? {} : { model: extra.model }),
    ...(extra.billing === undefined ? {} : { billing: extra.billing }),
  }
}

export function catalogStyles(): readonly unknown[] {
  return listCreationStyles()
}

export function catalogModes(): readonly unknown[] {
  return CREATION_MODES
}

export function catalogLayoutCount(): number {
  return LAYOUT_NAMES.length
}

export function catalogMaxStyles(): number {
  return MAX_CREATION_STYLES
}

export function catalogSources(drafts: readonly StudioDraft[]): {
  sources: CatalogSourceView[]
  unavailableSources: UnavailableSourceView[]
} {
  const sources: CatalogSourceView[] = []
  const unavailableSources: UnavailableSourceView[] = []
  for (const draft of drafts) {
    for (const entry of draft.exports) {
      const lookup = creationSourceOf([draft], entry.id)
      if (lookup.ok) {
        sources.push({
          ...lookup.source,
          draftTitle: draft.title,
          file: entry.file,
          created: entry.created,
          duration: entry.duration,
          frames: entry.frames,
          fps: entry.fps,
          sha256: entry.sha256,
        })
      } else {
        unavailableSources.push({
          exportId: entry.id,
          draftId: draft.id,
          draftTitle: draft.title,
          title: draft.title,
          file: entry.file,
          reason: lookup.message || SOURCE_UNAVAILABLE_REASON,
        })
      }
    }
  }
  return { sources, unavailableSources }
}

export function freeModelSnapshot(view: ModelCapabilityView): FreeModelView {
  return {
    profileKey: view.profileKey,
    purpose: view.purpose,
    displayName: view.displayName,
    provider: view.provider,
    modelId: view.modelId,
    configVersion: view.configVersion,
    capabilities: [...view.capabilities],
    available: view.available,
    unavailableReason: view.unavailableReason,
    authorization: {
      state: view.authorization.state,
      authorized: view.authorization.authorized,
      expiresAt: view.authorization.expiresAt,
    },
  }
}

export function historyOfRuns(runs: readonly CreationRunRecord[]): CreationStyleUse[] {
  const uses: CreationStyleUse[] = []
  for (const run of runs) {
    if (run.status !== 'completed' || run.mode === 'free') continue
    if (run.styleId === null || run.styleId.length === 0) continue
    uses.push({ styleId: run.styleId })
  }
  return uses
}

export function batchUsedOfRuns(runs: readonly CreationRunRecord[], batchId: string | undefined): string[] {
  if (batchId === undefined) return []
  return runs
    .filter(
      (run) =>
        run.status === 'completed' && run.mode !== 'free' && run.batchId === batchId && run.styleId !== null,
    )
    .map((run) => run.styleId as string)
}
