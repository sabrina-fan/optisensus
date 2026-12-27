import {
  BUILTIN_SOUND_SOURCES,
  SOUND_ACTION_GAINS,
  SOUND_ACTION_LABELS,
  SOUND_FADE_SECONDS,
  SOUND_MAX_AUTHOR_LENGTH,
  SOUND_MAX_EXTERNAL_SOUNDS,
  SOUND_MAX_MUTED_SHOTS,
  SOUND_MAX_SOURCE_LENGTH,
  SOUND_SOFT_PENALTY_DB,
} from './constants.ts'
import { SoundError } from './errors.ts'
import type {
  SoundActionKind,
  SoundActionRecord,
  SoundAssetRef,
  SoundCatalogEntry,
  SoundCueRecord,
  SoundPlanPayload,
  SoundProfile,
  SoundResolvedExternal,
  SoundShot,
  SoundSnapshot,
  SoundTimeline,
} from './types.ts'
import {
  approveLicense,
  digestOfPlan,
  isApprovedProfile,
  isIdentifier,
  isPositiveInt,
  isRecord,
  isSafeInt,
  isSha256,
  isSupportedAudioType,
  musicPlanFor,
  round6,
  validTimeline,
} from './values.ts'

const SHOT_KIND_PAIRS: readonly (readonly [SoundActionKind, SoundActionKind])[] = [
  ['tap', 'swipe'],
  ['pop', 'chime'],
]

type BuildSoundSnapshotInput = {
  editorRevision: number
  timeline: SoundTimeline
  profile: SoundProfile
  mutedShots: number[]
  externalSounds: SoundResolvedExternal[]
}

type BuildSoundSnapshotResult = {
  snapshot: SoundSnapshot
  planDigest: string
}

function invalidInput(message: string): never {
  throw new SoundError('SOUND_INVALID_INPUT', message)
}

function planInvalid(): never {
  throw new SoundError('SOUND_PLAN_INVALID', '音效方案校验失败，不能用于导出。')
}

function shotsOf(timeline: SoundTimeline, muted: ReadonlySet<number>): SoundShot[] {
  const length = Math.max(1, Math.round(timeline.fps))
  const shots: SoundShot[] = []
  for (let start = 0, index = 0; start < timeline.frameCount; index++) {
    const toFrame = timeline.bookShotEnds?.[index] ?? Math.min(start + length, timeline.frameCount)
    shots.push({
      index,
      fromFrame: start,
      toFrame,
      startSeconds: round6(start / timeline.fps),
      endSeconds: round6(toFrame / timeline.fps),
      muted: muted.has(index),
    })
    start = toFrame
  }
  return shots
}

function actionFrame(shot: SoundShot, fraction: number): number {
  const length = shot.toFrame - shot.fromFrame
  const offset = Math.min(length - 1, Math.round(length * fraction))
  return shot.fromFrame + Math.max(0, offset)
}

function baseAction(timeline: SoundTimeline, shot: SoundShot, ordinal: 1 | 2): SoundActionRecord {
  const primary = ordinal === 1
  const pair = SHOT_KIND_PAIRS[shot.index % SHOT_KIND_PAIRS.length]!
  const kind = primary ? pair[0] : pair[1]
  const gains = SOUND_ACTION_GAINS[kind]
  const builtin = BUILTIN_SOUND_SOURCES[kind]
  const frame = actionFrame(shot, primary ? 0.2 : 0.6)
  return {
    id: `act-${shot.index}-${ordinal}`,
    shotIndex: shot.index,
    frame,
    timeSeconds: round6(frame / timeline.fps),
    kind,
    label: SOUND_ACTION_LABELS[kind],
    intensity: primary ? 'primary' : 'secondary',
    softEligible: primary,
    builtin: true,
    catalogId: `builtin-${kind}@1`,
    source: builtin.source,
    author: builtin.author,
    license: builtin.license,
    naturalGainDb: gains.naturalGainDb,
    softGainDb: gains.naturalGainDb - SOUND_SOFT_PENALTY_DB,
    active: false,
    muted: shot.muted,
  }
}

function externalMetaOf(external: SoundResolvedExternal): { source: string; author: string } {
  const source = external.source.trim()
  const author = external.author.trim() || '未署名'
  if (
    source.length === 0 ||
    source.length > SOUND_MAX_SOURCE_LENGTH ||
    author.length > SOUND_MAX_AUTHOR_LENGTH
  ) {
    throw new SoundError('SOUND_ASSET_INVALID', '外部音效登记或动作点不合法')
  }
  return { source, author }
}

function validExternalIdentity(external: SoundResolvedExternal): boolean {
  return (
    isIdentifier(external.actionId) &&
    isIdentifier(external.assetId) &&
    isIdentifier(external.versionId) &&
    external.fileName.length > 0
  )
}

function validExternalMedia(external: SoundResolvedExternal): boolean {
  return (
    isSupportedAudioType(external.contentType) &&
    isSha256(external.sha256) &&
    isPositiveInt(external.byteSize)
  )
}

function validateResolvedExternal(external: SoundResolvedExternal): SoundResolvedExternal {
  const license = approveLicense(external.license)
  const meta = externalMetaOf(external)
  if (!validExternalIdentity(external) || !validExternalMedia(external)) {
    throw new SoundError('SOUND_ASSET_INVALID', '外部音效登记或动作点不合法')
  }
  return {
    actionId: external.actionId,
    assetId: external.assetId,
    versionId: external.versionId,
    fileName: external.fileName,
    contentType: external.contentType,
    sha256: external.sha256,
    byteSize: external.byteSize,
    source: meta.source,
    license,
    author: meta.author,
  }
}

function externalAsset(external: SoundResolvedExternal): SoundAssetRef {
  return {
    assetId: external.assetId,
    versionId: external.versionId,
    fileName: external.fileName,
    contentType: external.contentType,
    sha256: external.sha256,
    byteSize: external.byteSize,
  }
}

function applyExternal(
  actions: SoundActionRecord[],
  externalList: readonly SoundResolvedExternal[],
): SoundResolvedExternal[] {
  const order = new Map(actions.map((action, index) => [action.id, index]))
  order.set('music', actions.length)
  const seen = new Set<string>()
  const resolved = externalList.map((entry) => {
    if (seen.has(entry.actionId)) {
      throw new SoundError('SOUND_ASSET_INVALID', '同一动作点不能重复登记外部音效')
    }
    seen.add(entry.actionId)
    if (!order.has(entry.actionId)) {
      throw new SoundError('SOUND_ASSET_INVALID', '外部音效登记或动作点不合法')
    }
    return validateResolvedExternal(entry)
  })
  const sorted = [...resolved].sort((a, b) => (order.get(a.actionId) ?? 0) - (order.get(b.actionId) ?? 0))
  for (const entry of sorted) {
    if (entry.actionId === 'music') continue
    const action = actions[order.get(entry.actionId)!]!
    action.builtin = false
    action.catalogId = `ext-${entry.actionId}`
    action.source = entry.source
    action.author = entry.author
    action.license = entry.license
    action.asset = externalAsset(entry)
  }
  return sorted
}

function markActivity(actions: SoundActionRecord[], profile: SoundProfile): void {
  for (const action of actions) {
    if (action.muted) {
      action.active = false
    } else if (profile === 'natural') {
      action.active = true
    } else if (profile === 'soft') {
      action.active = action.softEligible
    } else {
      action.active = false
    }
  }
}

function cueOf(action: SoundActionRecord, timeline: SoundTimeline, profile: SoundProfile): SoundCueRecord {
  const base: SoundCueRecord = {
    id: `cue-${action.id}`,
    actionId: action.id,
    shotIndex: action.shotIndex,
    frame: action.frame,
    startSeconds: action.timeSeconds,
    sampleStart: Math.round((action.frame * 48000) / timeline.fps),
    kind: action.kind,
    label: action.label,
    builtin: action.builtin,
    softEligible: action.softEligible,
    catalogId: action.catalogId,
    source: action.source,
    author: action.author,
    license: action.license,
    gainDb: profile === 'soft' ? action.softGainDb : action.naturalGainDb,
    fadeSeconds: SOUND_FADE_SECONDS,
    durationSeconds: action.builtin ? SOUND_ACTION_GAINS[action.kind].durationSeconds : 0,
  }
  return action.asset === undefined ? base : { ...base, asset: action.asset }
}

function catalogOf(actions: readonly SoundActionRecord[]): SoundCatalogEntry[] {
  const catalog = new Map<string, SoundCatalogEntry>()
  for (const action of actions) {
    if (catalog.has(action.catalogId)) continue
    const entry: SoundCatalogEntry = {
      catalogId: action.catalogId,
      builtin: action.builtin,
      kind: action.kind,
      label: action.label,
      source: action.source,
      author: action.author,
      license: action.license,
    }
    if (action.asset !== undefined) {
      entry.assetId = action.asset.assetId
      entry.versionId = action.asset.versionId
      entry.fileName = action.asset.fileName
      entry.contentType = action.asset.contentType
      entry.sha256 = action.asset.sha256
      entry.byteSize = action.asset.byteSize
    }
    catalog.set(action.catalogId, entry)
  }
  return [...catalog.values()]
}

function validateMutedShots(
  mutedShots: readonly number[],
  shotCount: number,
  code: 'SOUND_INVALID_INPUT' | 'SOUND_PLAN_INVALID',
): number[] {
  if (!Array.isArray(mutedShots) || mutedShots.length > SOUND_MAX_MUTED_SHOTS) {
    throw new SoundError(
      code,
      code === 'SOUND_INVALID_INPUT' ? '静音镜头编号不合法' : '音效方案校验失败，不能用于导出。',
    )
  }
  const seen = new Set<number>()
  for (const shot of mutedShots) {
    if (!isSafeInt(shot) || shot < 0 || shot >= shotCount || seen.has(shot)) {
      throw new SoundError(
        code,
        code === 'SOUND_INVALID_INPUT' ? '静音镜头编号不合法' : '音效方案校验失败，不能用于导出。',
      )
    }
    seen.add(shot)
  }
  return [...seen].sort((a, b) => a - b)
}

export function derive(input: BuildSoundSnapshotInput): SoundPlanPayload {
  if (!isApprovedProfile(input.profile)) planInvalid()
  if (!isSafeInt(input.editorRevision) || input.editorRevision < 0) planInvalid()
  if (input.externalSounds.length > SOUND_MAX_EXTERNAL_SOUNDS) planInvalid()
  if (!Array.isArray(input.mutedShots)) planInvalid()
  const shots = shotsOf(input.timeline, new Set(input.mutedShots))
  const normalizedMuted = validateMutedShots(input.mutedShots, shots.length, 'SOUND_PLAN_INVALID')
  const rebuiltShots = shotsOf(input.timeline, new Set(normalizedMuted))
  const actions = rebuiltShots.flatMap((shot) => [
    baseAction(input.timeline, shot, 1),
    baseAction(input.timeline, shot, 2),
  ])
  const externalSounds = applyExternal(actions, input.externalSounds)
  markActivity(actions, input.profile)
  const cues = actions
    .filter((action) => action.active)
    .map((action) => cueOf(action, input.timeline, input.profile))
  const base = {
    formatVersion: 1 as const,
    editorRevision: input.editorRevision,
    timeline: input.timeline,
    profile: input.profile,
    mutedShots: normalizedMuted,
    shots: rebuiltShots,
    actions,
    cues,
    music: musicPlanFor(input.timeline),
    catalog: catalogOf(actions),
    externalSounds,
  }
  return { ...base, planDigest: digestOfPlan(base) }
}

function shotCountOf(timeline: SoundTimeline): number {
  const length = Math.max(1, Math.round(timeline.fps))
  return timeline.bookShotEnds?.length ?? Math.ceil(timeline.frameCount / length)
}

function validateExternalEnvelope(externalSounds: unknown): void {
  if (!Array.isArray(externalSounds) || externalSounds.length > SOUND_MAX_EXTERNAL_SOUNDS) {
    throw new SoundError('SOUND_ASSET_INVALID', '外部音效登记或动作点不合法')
  }
  for (const entry of externalSounds) {
    if (!isRecord(entry) || typeof entry.license !== 'string') {
      throw new SoundError('SOUND_ASSET_INVALID', '外部音效登记或动作点不合法')
    }
    if (entry.license.trim().length > 0) approveLicense(entry.license)
  }
}

function validateBuildEnvelope(input: BuildSoundSnapshotInput): void {
  if (!isApprovedProfile(input.profile)) invalidInput('音效模式不合法')
  if (!isSafeInt(input.editorRevision) || input.editorRevision < 0) invalidInput('工程修订编号不合法')
  if (!validTimeline(input.timeline)) {
    throw new SoundError('SOUND_MEDIA_INVALID', '工程源视频时间线无效')
  }
  if (!Array.isArray(input.mutedShots)) invalidInput('静音镜头编号不合法')
  validateMutedShots(input.mutedShots, shotCountOf(input.timeline), 'SOUND_INVALID_INPUT')
  validateExternalEnvelope(input.externalSounds)
}

export function buildSoundSnapshot(input: BuildSoundSnapshotInput): BuildSoundSnapshotResult {
  validateBuildEnvelope(input)
  const snapshot = derive(input)
  return { snapshot, planDigest: snapshot.planDigest }
}
