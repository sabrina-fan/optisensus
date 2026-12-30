import type { ModelCapabilityView } from './mp-005-views.js'
import { CREATION_MODES, MAX_CREATION_STYLES } from './books/creation-styles.js'
import { creationSourceOf } from './books/creation-follow.js'
import type {
  CreationPlan,
  CreationRequest,
  CreationRunRecord,
  CreationSourceSnapshot,
  CreationStyleUse,
} from './books/creation-types.js'
import type { StudioDraft } from './books/studio-types.js'

const SOURCE_UNAVAILABLE_REASON = '这条历史成片缺少可用分镜或已移除，无法延续，请重新选择本书成片。'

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

function layoutOf(value: unknown): 0 | 1 | 2 {
  if (value === 0 || value === 1 || value === 2) return value
  throw new Error('创作方案版式无效')
}

function isPlanRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredPlanString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value !== 'string') throw new Error('创作方案记录无效')
  return value
}

function rankingOf(value: unknown): CreationPlan['ranking'] | undefined {
  if (!Array.isArray(value)) return undefined
  return value
    .filter(isPlanRecord)
    .map((entry) => ({ styleId: String(entry.styleId), score: Number(entry.score) }))
}

function applyOptionalPlanFields(plan: CreationPlan, record: Record<string, unknown>): void {
  if (typeof record.brief === 'string') plan.brief = record.brief
  if (typeof record.batchId === 'string') plan.batchId = record.batchId
  if (typeof record.batchIndex === 'number') plan.batchIndex = record.batchIndex
  if (Array.isArray(record.styleIds)) plan.styleIds = record.styleIds.map(String)
  const ranking = rankingOf(record.ranking)
  if (ranking !== undefined) plan.ranking = ranking
  if (isPlanRecord(record.source)) plan.source = record.source as NonNullable<CreationPlan['source']>
}

export function planFromRecord(record: Record<string, unknown>): CreationPlan {
  const plan: CreationPlan = {
    mode: requiredPlanString(record, 'mode') as CreationPlan['mode'],
    styleId: requiredPlanString(record, 'styleId'),
    styleName: requiredPlanString(record, 'styleName'),
    layout: layoutOf(record.layout),
    layoutName: requiredPlanString(record, 'layoutName'),
    reason: requiredPlanString(record, 'reason'),
    seed: requiredPlanString(record, 'seed'),
    request: isPlanRecord(record.request) ? { ...record.request } : {},
  }
  if (typeof record.footageDigest === 'string') plan.footageDigest = record.footageDigest
  applyOptionalPlanFields(plan, record)
  return plan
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
  if (plan.footageDigest) record.footageDigest = plan.footageDigest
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

export function catalogModes(): readonly unknown[] {
  return CREATION_MODES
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

// 同一版草稿重放一键随机时，仅排除这版已导出的同请求结果。候选仍取当前授权目录。
function randomReplays(request: CreationRequest, draft: StudioDraft) {
  const ids = new Set<string>()
  if (request.mode !== 'random' || request.batchId !== undefined) return ids
  for (const film of draft.exports) {
    if (film.revision !== draft.revision || film.creation?.mode !== 'random') continue
    if (film.creation.batchId == null) ids.add(film.creation.runId)
  }
  return ids
}

function completedStyle(run: CreationRunRecord): CreationStyleUse | undefined {
  if (run.status !== 'completed' || run.mode === 'free' || !run.styleId?.trim()) return undefined
  const name = run.plan.layoutName
  const use: CreationStyleUse = { styleId: run.styleId }
  if (typeof name === 'string' && name.trim()) use.layoutName = name.trim()
  return use
}

// listRuns 已按新到旧排列。当前批次独立计数，不能再占同书的近期历史。
export function historyOfRuns(
  runs: readonly CreationRunRecord[],
  request: CreationRequest,
  draft: StudioDraft,
) {
  const replays = randomReplays(request, draft)
  const history: CreationStyleUse[] = []
  const batchUsed: CreationStyleUse[] = []
  for (const run of runs) {
    const use = completedStyle(run)
    if (!use) continue
    if (run.batchId === null && run.draftId === draft.id && run.mode === 'random' && replays.has(run.id))
      continue
    if (run.batchId === request.batchId) batchUsed.push(use)
    else history.push(use)
  }
  return { history, batchUsed }
}
