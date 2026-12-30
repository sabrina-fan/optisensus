import { editorLayerCatalog, layersOf, isMainLayer } from './layers.ts'
import { randomUUID } from 'node:crypto'
import { EditorError } from './errors.ts'
import { offPauseTrim, outputTimelineOf, pauseTrimSummaryOf, type OutputTimeline } from './pause-timeline.ts'
import { descriptionOf, mappedSubtitleFields, secondsOf } from './timeline-pause.ts'
import {
  EDITOR_AUDIO_TRACK,
  EDITOR_MAX_REPLACEMENTS,
  EDITOR_MAX_SUBTITLES,
  EDITOR_MAX_SUBTITLE_LENGTH,
  EDITOR_SOURCE_INSTANCE,
  EDITOR_SOURCE_NODE,
  type EditorAssetKind,
  type EditorAssetRef,
  type EditorEndMode,
  type EditorLayer,
  type EditorReplacement,
  type EditorRevisionSummary,
  type EditorSnapshot,
  type EditorSubtitle,
  type EditorSummaryReplacement,
  type InitTimelineInput,
  type ReplacementInput,
  type SaveTimelineInput,
  type SubtitleInput,
} from './types.ts'

type ReplacementFields = {
  input: ReplacementInput
  frameCount: number
  assets: ReadonlyMap<string, EditorAssetRef>
  layers: readonly EditorLayer[]
}

type EditorTextMeta = {
  revision: number
  createdAt: string
  createdByUserId: string
}

const MAX_DIMENSION = 16_384
const MAX_FPS = 240
const MAX_FRAMES = 1_000_000
const MAX_SOURCE_FRAMES = 1_000_000
const SUBTITLE_ID = /^[A-Za-z0-9._:-]{1,64}$/u
const SUBTITLE_INSTANCE = /^[A-Za-z0-9._:-]{1,64}$/u

export function editorAssetKey(assetId: string, versionId: string): string {
  return `${assetId}\u0000${versionId}`
}

function invalid(code: ConstructorParameters<typeof EditorError>[0], message: string): never {
  throw new EditorError(code, message)
}

function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function isDimension(value: unknown): value is number {
  return isSafeInt(value) && value >= 1 && value <= MAX_DIMENSION
}

function isFps(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= MAX_FPS
}

function validateFrameSettings(input: InitTimelineInput): void {
  if (!isDimension(input.width) || !isDimension(input.height)) {
    invalid('EDITOR_INVALID_INPUT', '时间线尺寸不合法')
  }
  if (!isFps(input.fps)) invalid('EDITOR_INVALID_INPUT', '时间线帧率不合法')
  if (!isSafeInt(input.frameCount) || input.frameCount < 1 || input.frameCount > MAX_FRAMES) {
    invalid('EDITOR_INVALID_INPUT', '时间线帧数不合法')
  }
}

function validSubtitleText(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (text.length === 0 || text.length > EDITOR_MAX_SUBTITLE_LENGTH) return false
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return false
  }
  return true
}

function subtitleIdOf(value: unknown): string {
  if (value === undefined) return `sub_${randomUUID()}`
  if (typeof value === 'string' && SUBTITLE_ID.test(value)) return value
  return invalid('EDITOR_SUBTITLE_INVALID', '字幕编号不合法')
}

function subtitleOf(input: SubtitleInput, frameCount: number): EditorSubtitle {
  if (
    typeof input.text !== 'string' ||
    !validSubtitleText(input.text) ||
    !isSafeInt(input.fromFrame) ||
    !isSafeInt(input.toFrame) ||
    input.fromFrame < 0 ||
    input.toFrame <= input.fromFrame ||
    input.toFrame > frameCount
  ) {
    invalid('EDITOR_SUBTITLE_INVALID', '字幕时间或文本不合法')
  }
  return {
    id: subtitleIdOf(input.id),
    fromFrame: input.fromFrame,
    toFrame: input.toFrame,
    text: input.text.trim(),
  }
}

function normalizeSubtitles(inputs: readonly SubtitleInput[], frameCount: number): EditorSubtitle[] {
  if (inputs.length > EDITOR_MAX_SUBTITLES) {
    invalid('EDITOR_SUBTITLE_INVALID', '最多保留 200 条字幕')
  }
  const subtitles = inputs.map((input) => subtitleOf(input, frameCount))
  const seen = new Set<string>()
  for (const subtitle of subtitles) {
    if (seen.has(subtitle.id)) invalid('EDITOR_SUBTITLE_DUPLICATE', '字幕编号不能重复')
    seen.add(subtitle.id)
  }
  return subtitles.sort(
    (left, right) =>
      left.fromFrame - right.fromFrame || left.toFrame - right.toFrame || left.id.localeCompare(right.id),
  )
}

function replacementEndMode(value: unknown): EditorEndMode {
  if (value === 'loop' || value === 'hold') return value
  return invalid('EDITOR_REPLACEMENT_ASSET_INVALID', '未知的片尾处理方式。')
}

function timingFields(
  input: ReplacementInput,
  asset: EditorAssetRef,
): Pick<EditorReplacement, 'sourceIn' | 'sourceFrames' | 'endMode'> {
  const present = [input.sourceIn, input.sourceFrames, input.endMode].filter(
    (value) => value !== undefined,
  ).length
  if (present === 0) return {}
  if (present !== 3) invalid('EDITOR_REPLACEMENT_ASSET_INVALID', '选段字段必须同时提供')
  const sourceFrames = input.sourceFrames
  const sourceIn = input.sourceIn
  if (asset.kind !== 'video') {
    invalid('EDITOR_REPLACEMENT_ASSET_INVALID', '选段必须绑定视频素材。')
  }
  if (
    !isSafeInt(sourceFrames) ||
    sourceFrames < 1 ||
    sourceFrames > MAX_SOURCE_FRAMES ||
    !isSafeInt(sourceIn) ||
    sourceIn < 0 ||
    sourceIn >= sourceFrames
  ) {
    invalid('EDITOR_REPLACEMENT_ASSET_INVALID', '选段帧范围不合法')
  }
  return { sourceIn, sourceFrames, endMode: replacementEndMode(input.endMode) }
}

function identityFieldsOf(
  input: ReplacementInput,
  layers: readonly EditorLayer[],
): { nodeId: string; instance: string; layer: EditorLayer } {
  const nodeId = input.nodeId ?? EDITOR_SOURCE_NODE
  const instance = input.instance ?? EDITOR_SOURCE_INSTANCE
  if (nodeId.length === 0 || nodeId.length > 64 || !SUBTITLE_INSTANCE.test(nodeId)) {
    invalid('EDITOR_REPLACEMENT_INVALID', '所选元素编号不合法。')
  }
  if (instance.length === 0 || instance.length > 64 || !SUBTITLE_INSTANCE.test(instance)) {
    invalid('EDITOR_REPLACEMENT_INVALID', '替换实例不合法')
  }
  const layer = layers.find((entry) => entry.nodeId === nodeId && entry.instance === instance)
  if (!layer) invalid('EDITOR_REPLACEMENT_INVALID', '所选元素不属于当前工程。')
  return { nodeId, instance, layer }
}

function rangeOf(input: ReplacementInput, frameCount: number): { fromFrame: number; toFrame: number } {
  if (
    !isSafeInt(input.fromFrame) ||
    !isSafeInt(input.toFrame) ||
    input.fromFrame < 0 ||
    input.toFrame <= input.fromFrame ||
    input.toFrame > frameCount
  ) {
    invalid('EDITOR_REPLACEMENT_INVALID', '替换帧范围超出时间线')
  }
  return { fromFrame: input.fromFrame, toFrame: input.toFrame }
}

function focusOf(input: ReplacementInput): Pick<EditorReplacement, 'x' | 'y'> {
  const result: Pick<EditorReplacement, 'x' | 'y'> = {}
  for (const key of ['x', 'y'] as const) {
    const value = input[key]
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
      invalid('EDITOR_REPLACEMENT_INVALID', '替换焦点必须位于 0 到 100 之间。')
    }
    result[key] = value
  }
  return result
}

function replacementOf(fields: ReplacementFields): EditorReplacement {
  const { input, frameCount, assets, layers } = fields
  const { layer, ...identity } = identityFieldsOf(input, layers)
  const range = rangeOf(input, frameCount)
  if (range.fromFrame < layer.fromFrame || range.toFrame > layer.toFrame) {
    invalid('EDITOR_REPLACEMENT_INVALID', '替换帧范围超出所选元素的出场时段。')
  }
  const asset = assets.get(editorAssetKey(input.assetId, input.versionId))
  if (!asset) invalid('EDITOR_ASSET_UNAVAILABLE', '替换素材不存在或无权访问')
  const timing = timingFields(input, asset)
  const focus = focusOf(input)
  return { ...identity, ...range, asset, ...focus, ...timing }
}

function assertNoOverlap(replacements: readonly EditorReplacement[]): void {
  const previousEnd = new Map<string, number>()
  for (const replacement of replacements) {
    const key = `${replacement.nodeId}\u0000${replacement.instance}`
    if (replacement.fromFrame < (previousEnd.get(key) ?? -1)) {
      invalid('EDITOR_REPLACEMENT_OVERLAP', '同一元素的修改时段不能重叠。')
    }
    previousEnd.set(key, Math.max(previousEnd.get(key) ?? -1, replacement.toFrame))
  }
}

function normalizeReplacements(
  layers: readonly EditorLayer[],
  inputs: readonly ReplacementInput[],
  frameCount: number,
  assets: ReadonlyMap<string, EditorAssetRef>,
): EditorReplacement[] {
  if (inputs.length > EDITOR_MAX_REPLACEMENTS) {
    invalid('EDITOR_REPLACEMENT_INVALID', '最多保留 200 处素材编辑。')
  }
  const layerOrder = new Map(layers.map((layer) => [`${layer.nodeId}\u0000${layer.instance}`, layer.zIndex]))
  const replacements = inputs
    .map((input) => replacementOf({ input, frameCount, assets, layers }))
    .sort(
      (left, right) =>
        (layerOrder.get(`${left.nodeId}\u0000${left.instance}`) ?? 0) -
          (layerOrder.get(`${right.nodeId}\u0000${right.instance}`) ?? 0) ||
        left.fromFrame - right.fromFrame ||
        left.toFrame - right.toFrame,
    )
  assertNoOverlap(replacements)
  return replacements
}

function audioOf(asset: EditorAssetRef): EditorSnapshot['audio'] {
  return {
    trackId: EDITOR_AUDIO_TRACK,
    source: 'original',
    assetId: asset.assetId,
    versionId: asset.versionId,
    fileName: asset.fileName,
    preserved: true,
  }
}

function validAssetKind(kind: unknown): kind is EditorAssetKind {
  return kind === 'image' || kind === 'video'
}

export function buildInitialSnapshot(input: InitTimelineInput, source: EditorAssetRef): EditorSnapshot {
  if (!validAssetKind(source.kind) || source.kind !== 'video') {
    invalid('EDITOR_SOURCE_UNSUPPORTED', '工程源素材仅支持视频')
  }
  validateFrameSettings(input)
  return {
    formatVersion: 1,
    source: {
      nodeId: EDITOR_SOURCE_NODE,
      asset: { ...source },
      width: input.width,
      height: input.height,
      fps: input.fps,
      frameCount: input.frameCount,
    },
    layers: editorLayerCatalog(input),
    audio: audioOf(source),
    replacements: [],
    subtitles: normalizeSubtitles(input.subtitles, input.frameCount),
    pauseTrim: offPauseTrim(),
  }
}

export function buildRevisionSnapshot(
  previous: EditorSnapshot,
  input: SaveTimelineInput,
  assets: ReadonlyMap<string, EditorAssetRef>,
): EditorSnapshot {
  const layers = layersOf(previous)
  const replacements = normalizeReplacements(layers, input.replacements, previous.source.frameCount, assets)
  const subtitles = normalizeSubtitles(input.subtitles, previous.source.frameCount)
  for (const replacement of replacements) {
    if (!validAssetKind(replacement.asset.kind)) {
      invalid('EDITOR_REPLACEMENT_ASSET_INVALID', '仅支持图片或视频替换素材')
    }
  }
  return {
    formatVersion: 1,
    source: { ...previous.source, asset: { ...previous.source.asset } },
    layers,
    audio: { ...previous.audio },
    replacements,
    subtitles,
    pauseTrim: offPauseTrim(),
  }
}

function summaryReplacements(snapshot: EditorSnapshot): EditorSummaryReplacement[] {
  const { fps } = snapshot.source
  const layered = snapshot.replacements.some(
    (entry) =>
      !isMainLayer(entry) || entry.x !== undefined || entry.y !== undefined || entry.sourceIn !== undefined,
  )
  return snapshot.replacements.map(({ asset, fromFrame, toFrame, ...fields }) => ({
    ...(layered ? fields : {}),
    fromFrame,
    toFrame,
    startSeconds: secondsOf(fromFrame, fps),
    endSeconds: secondsOf(toFrame, fps),
    assetId: asset.assetId,
    versionId: asset.versionId,
    name: asset.name,
    kind: asset.kind,
  }))
}

function summarySubtitles(
  snapshot: EditorSnapshot,
  timeline: OutputTimeline,
): EditorRevisionSummary['subtitles'] {
  const { fps } = snapshot.source
  return snapshot.subtitles.map((entry) => ({
    fromFrame: entry.fromFrame,
    toFrame: entry.toFrame,
    startSeconds: secondsOf(entry.fromFrame, fps),
    endSeconds: secondsOf(entry.toFrame, fps),
    text: entry.text,
    ...mappedSubtitleFields(entry, timeline, fps),
  }))
}

export function revisionSummary(snapshot: EditorSnapshot, meta: EditorTextMeta): EditorRevisionSummary {
  const timeline = outputTimelineOf(snapshot)
  const replacements = summaryReplacements(snapshot)
  const subtitles = summarySubtitles(snapshot, timeline)
  return {
    revision: meta.revision,
    kind: meta.revision === 0 ? 'initial' : 'revision',
    description: descriptionOf(snapshot, meta.revision),
    createdAt: meta.createdAt,
    createdByUserId: meta.createdByUserId,
    durationSeconds: timeline.outputDurationSeconds,
    width: snapshot.source.width,
    height: snapshot.source.height,
    fps: snapshot.source.fps,
    frameCount: timeline.outputFrameCount,
    source: {
      assetId: snapshot.source.asset.assetId,
      versionId: snapshot.source.asset.versionId,
      name: snapshot.source.asset.name,
      kind: snapshot.source.asset.kind,
    },
    audio: { ...snapshot.audio },
    replacementCount: replacements.length,
    replacements,
    subtitleCount: subtitles.length,
    subtitles,
    pauseTrim: pauseTrimSummaryOf(snapshot),
  }
}

export { editorPreview } from './preview.ts'
