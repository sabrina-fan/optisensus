import type { PreviewAssetSummary } from './preview-model.ts'
import type {
  SoundAudioOption,
  SoundDraft,
  SoundExternalDraft,
  SoundPreviewCue,
  SoundSaveRequestBody,
} from './sound-draft-types.ts'
import type { SoundActionKind, SoundActionRecord, SoundProfile, SoundSnapshot } from './sound-types.ts'

export { parseSoundComparisonPayload, parseSoundExportPayload, parseSoundState } from './sound-parsers.ts'

export const SOUND_LICENSE_OPTIONS = [
  { value: 'CC0-1.0', label: 'CC0-1.0 · 公共领域' },
  { value: 'CC-BY-4.0', label: 'CC-BY-4.0 · 需署名' },
  { value: 'UNLICENSED', label: 'UNLICENSED · 未授权（保存将被拒绝）' },
] as const

const AUDIO_CONTENT_TYPES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/aac',
  'audio/flac',
])

export function soundProfileLabel(profile: SoundProfile): string {
  if (profile === 'natural') return '自动'
  if (profile === 'soft') return '轻柔'
  return '关闭'
}

export function soundProfileDescription(profile: SoundProfile): string {
  if (profile === 'natural') return '每镜两个动作音效，按动作帧起音'
  if (profile === 'soft') return '仅主动作音效，增益降低 5.5dB'
  return '仅保留完整口播与固定配乐，不入动作音效'
}

export function soundActionStatusLabel(action: SoundActionRecord, draft: SoundDraft): string {
  if (draft.mutedShots.includes(action.shotIndex)) return '本镜已关闭'
  if (draft.profile === 'off') return '关闭模式不生效'
  if (draft.profile === 'soft' && !action.softEligible) return '轻柔模式略过'
  return '本次生效'
}

export function toggleMutedShot(mutedShots: readonly number[], index: number): number[] {
  const next = new Set(mutedShots)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  return [...next].sort((left, right) => left - right)
}

export function soundAudioOptions(assets: readonly PreviewAssetSummary[]): SoundAudioOption[] {
  const options: SoundAudioOption[] = []
  for (const asset of assets) {
    const version = asset.currentVersion
    if (!version) continue
    if (!AUDIO_CONTENT_TYPES.has(version.contentType.toLowerCase())) continue
    options.push({
      id: asset.id,
      versionId: version.versionId,
      name: asset.name,
      fileName: version.fileName,
      contentType: version.contentType,
      sha256: version.sha256,
      byteSize: version.byteSize,
    })
  }
  return options
}

function firstText(...values: readonly (string | undefined)[]): string {
  for (const value of values) {
    if (value !== undefined && value.length > 0) return value
  }
  return ''
}

function firstNumber(...values: readonly (number | undefined)[]): number {
  for (const value of values) {
    if (value !== undefined) return value
  }
  return 0
}

function externalDraftOf(
  plan: SoundSnapshot,
  entry: SoundSnapshot['externalSounds'][number],
): SoundExternalDraft {
  const catalogId = `ext-${entry.actionId}`
  const catalog = plan.catalog.find((item) => item.catalogId === catalogId && item.assetId === entry.assetId)
  const asset = plan.actions.find((item) => item.id === entry.actionId)?.asset
  return {
    key: `external-${entry.actionId}-${entry.assetId}-${entry.versionId}`,
    actionId: entry.actionId,
    assetId: entry.assetId,
    versionId: entry.versionId,
    fileName: firstText(entry.fileName, catalog?.fileName, asset?.fileName),
    contentType: firstText(entry.contentType, catalog?.contentType, asset?.contentType),
    sha256: firstText(entry.sha256, catalog?.sha256, asset?.sha256),
    byteSize: firstNumber(entry.byteSize, catalog?.byteSize, asset?.byteSize),
    source: entry.source,
    license: entry.license,
    author: entry.author,
  }
}

export function draftFromPlan(plan: SoundSnapshot | null): SoundDraft {
  if (!plan) return { profile: 'natural', mutedShots: [], externalSounds: [] }
  return {
    profile: plan.profile,
    mutedShots: [...plan.mutedShots].sort((left, right) => left - right),
    externalSounds: plan.externalSounds.map((entry) => externalDraftOf(plan, entry)),
  }
}

export function createExternalDraft(
  key: string,
  actionId: string,
  asset: SoundAudioOption,
  fields: { source: string; license: string; author: string },
): SoundExternalDraft {
  return {
    key,
    actionId,
    assetId: asset.id,
    versionId: asset.versionId,
    fileName: asset.fileName,
    contentType: asset.contentType,
    sha256: asset.sha256,
    byteSize: asset.byteSize,
    source: fields.source,
    license: fields.license,
    author: fields.author,
  }
}

export function updateExternalDraft(
  externalSounds: readonly SoundExternalDraft[],
  key: string,
  patch: Partial<Pick<SoundExternalDraft, 'source' | 'license' | 'author'>>,
): SoundExternalDraft[] {
  return externalSounds.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry))
}

export function removeExternalDraft(
  externalSounds: readonly SoundExternalDraft[],
  key: string,
): SoundExternalDraft[] {
  return externalSounds.filter((entry) => entry.key !== key)
}

export function saveSoundPayload(
  expectedRevision: number,
  editorRevision: number,
  draft: SoundDraft,
): SoundSaveRequestBody {
  return {
    expectedRevision,
    editorRevision,
    profile: draft.profile,
    mutedShots: [...draft.mutedShots].sort((left, right) => left - right),
    externalSounds: draft.externalSounds.map((entry) => {
      const author = entry.author.trim()
      return {
        actionId: entry.actionId,
        assetId: entry.assetId,
        versionId: entry.versionId,
        source: entry.source.trim(),
        license: entry.license,
        ...(author.length === 0 ? {} : { author }),
      }
    }),
  }
}

const BUILTIN_DURATION_SECONDS: Record<SoundActionKind, number> = {
  tap: 0.16,
  swipe: 0.24,
  pop: 0.18,
  chime: 0.32,
}

function restoredBuiltin(action: SoundActionRecord): SoundActionRecord {
  const { asset: _asset, ...rest } = action
  return {
    ...rest,
    builtin: true,
    catalogId: `builtin-${action.kind}@1`,
    source: `builtin:synthetic-${action.kind}@1`,
    author: 'Optisensus 洁净室合成',
    license: 'CC0-1.0',
  }
}

function previewDuration(
  action: SoundActionRecord,
  saved: SoundSnapshot['cues'][number] | undefined,
): number {
  if (!action.builtin) return saved?.durationSeconds ?? 0
  if (saved?.builtin) return saved.durationSeconds
  return BUILTIN_DURATION_SECONDS[action.kind]
}

function previewCueOf(action: SoundActionRecord, plan: SoundSnapshot, draft: SoundDraft): SoundPreviewCue {
  const saved = plan.cues.find((cue) => cue.actionId === action.id)
  const rate = plan.music.sampleRate
  const fps = plan.music.fps
  const gainDb = draft.profile === 'natural' ? action.naturalGainDb : action.softGainDb
  return {
    actionId: action.id,
    shotIndex: action.shotIndex,
    frame: action.frame,
    timeSeconds: action.timeSeconds,
    sampleStart: Math.round((action.frame * rate) / fps),
    kind: action.kind,
    label: action.label,
    builtin: action.builtin,
    softEligible: action.softEligible,
    catalogId: action.catalogId,
    source: action.source,
    author: action.author,
    license: action.license,
    gainDb,
    durationSeconds: previewDuration(action, saved),
    ...(action.asset === undefined ? {} : { asset: action.asset }),
  }
}

function actionEnabledInDraft(action: SoundActionRecord, draft: SoundDraft): boolean {
  if (draft.profile === 'off') return false
  if (draft.mutedShots.includes(action.shotIndex)) return false
  return draft.profile === 'natural' || action.softEligible
}

export function effectiveActionsOf(plan: SoundSnapshot, draft: SoundDraft): SoundActionRecord[] {
  const byAction = new Map(draft.externalSounds.map((entry) => [entry.actionId, entry]))
  return plan.actions.map((action) => {
    const entry = byAction.get(action.id)
    if (!entry) return action.builtin ? action : restoredBuiltin(action)
    return {
      ...action,
      builtin: false,
      catalogId: `ext-${action.id}`,
      source: entry.source,
      author: entry.author,
      license: entry.license,
      asset: {
        assetId: entry.assetId,
        versionId: entry.versionId,
        fileName: entry.fileName,
        contentType: entry.contentType,
        sha256: entry.sha256,
        byteSize: entry.byteSize,
      },
    }
  })
}

export function previewCuesOf(plan: SoundSnapshot, draft: SoundDraft): SoundPreviewCue[] {
  return effectiveActionsOf(plan, draft)
    .filter((action) => actionEnabledInDraft(action, draft))
    .map((action) => previewCueOf(action, plan, draft))
}

export function mutedShotsLabel(mutedShots: readonly number[]): string {
  if (mutedShots.length === 0) return '无'
  return mutedShots.map((index) => `镜头 ${index + 1}`).join('、')
}

export function formatDb(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value.toFixed(digits)} dB`
}

export function formatSeconds(value: number): string {
  return `${Number(value.toFixed(3))}s`
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function shortDigest(hash: string, length = 10): string {
  if (hash.length <= length) return hash
  return hash.slice(0, length)
}

export function formatSoundTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}
