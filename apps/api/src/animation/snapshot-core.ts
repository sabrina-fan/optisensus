import { parseCardLook } from '../render/card-look.ts'
import { AnimationError } from './errors.ts'
import type { AnimationOutputInput } from './policy.ts'
import type { AnimationRecipe } from './recipes.ts'
import { parseAnimationTemplateDocument } from './template-contract.ts'
import type {
  AnimationAssetSnapshot,
  AnimationImageType,
  AnimationSnapshotPayload,
  AnimationTemplateDocument,
  AnimationTimeline,
} from './types.ts'
import {
  animationImageType,
  animationInputPath,
  identifierOf,
  integerOf,
  nonEmptyText,
  sha256Of,
} from './values.ts'
import { parseTemplateSnapshot } from '../templates/snapshot.ts'

export function snapshotInvalid(message?: string): never {
  throw new AnimationError('ANIMATION_SNAPSHOT_INVALID', message ?? '动画快照校验失败')
}

export function requiredField<T>(value: T | undefined, message?: string): T {
  if (value === undefined) snapshotInvalid(message)
  return value
}

export function snapshotDigestOf(value: unknown): string {
  try {
    return parseTemplateSnapshot(value).snapshotHash
  } catch {
    snapshotInvalid('动画快照不是有效 JSON')
  }
}

function validDimensions(output: AnimationOutputInput, recipe: AnimationRecipe): boolean {
  const limits = recipe.limits
  const { width, height } = output
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width >= limits.minDimension &&
    width <= limits.maxWidth &&
    height >= limits.minDimension &&
    height <= limits.maxHeight &&
    width % 2 === 0 &&
    height % 2 === 0 &&
    width * height <= limits.maxPixels
  )
}

function validClock(output: AnimationOutputInput, recipe: AnimationRecipe): boolean {
  const limits = recipe.limits
  const { fps, frames } = output
  return (
    Number.isSafeInteger(fps) &&
    Number.isSafeInteger(frames) &&
    fps >= limits.minFps &&
    fps <= limits.maxFps &&
    frames >= limits.minFrames &&
    frames <= limits.maxFrames &&
    frames / fps <= limits.maxDurationSeconds + 1e-9
  )
}

export function timelineOf(output: AnimationOutputInput, recipe: AnimationRecipe): AnimationTimeline {
  if (!validDimensions(output, recipe) || !validClock(output, recipe)) {
    throw new AnimationError('ANIMATION_TIMELINE_INVALID', '动画时间线参数不合法')
  }
  return {
    width: output.width,
    height: output.height,
    fps: output.fps,
    frames: output.frames,
    durationSeconds: output.frames / output.fps,
  }
}

export type SnapshotTemplateMeta = {
  templateId: string
  version: number
  name: string
  snapshotHash: string
}

type BuildAnimationSnapshotInput = {
  look?: AnimationSnapshotPayload['look']
  template: SnapshotTemplateMeta
  snapshot: unknown
  asset: {
    assetId: string
    versionId: string
    name: string
    contentType: string
    fileName: string
    sha256: string
    byteSize: number
  }
  output: AnimationOutputInput
}

export function validAssetSnapshot(asset: AnimationAssetSnapshot, recipe: AnimationRecipe): void {
  if (asset.byteSize > recipe.limits.maxImageBytes) {
    throw new AnimationError('ANIMATION_ASSET_TOO_LARGE', '素材超过动画渲染大小上限')
  }
}

function checkedLook(input: unknown, frames: number) {
  try {
    return parseCardLook(input, frames)
  } catch {
    snapshotInvalid('画面调整参数无效')
  }
}
export function assembleSnapshot(input: {
  look?: unknown
  recipe: AnimationRecipe
  document: AnimationTemplateDocument
  template: SnapshotTemplateMeta
  asset: AnimationAssetSnapshot
  timeline: AnimationTimeline
}): AnimationSnapshotPayload {
  const { recipe, document, template, asset, timeline } = input
  validAssetSnapshot(asset, recipe)
  return {
    formatVersion: 1,
    ...(input.look === undefined ? {} : { look: checkedLook(input.look, timeline.frames) }),
    recipe: { id: recipe.id, version: recipe.version },
    engine: recipe.engine,
    renderTemplate: { id: recipe.renderTemplate.id, version: recipe.renderTemplate.version },
    effect: recipe.effect.id,
    title: document.title,
    font: { family: recipe.font.family },
    audio: { mode: recipe.audio.mode },
    input: {
      path: animationInputPath(asset.contentType),
      kind: 'image',
      asset,
    },
    timeline,
    timeoutMs: recipe.timeoutMs,
    template: {
      templateId: template.templateId,
      version: template.version,
      name: template.name,
      kind: 'editing-style',
      snapshotHash: template.snapshotHash,
      snapshot: document,
    },
  }
}

function assetSnapshotOf(
  asset: BuildAnimationSnapshotInput['asset'],
  type: AnimationImageType,
): AnimationAssetSnapshot {
  const assetId = identifierOf(asset.assetId)
  const versionId = identifierOf(asset.versionId)
  const name = nonEmptyText(asset.name, 255)
  const fileName = nonEmptyText(asset.fileName, 255)
  const sha256 = sha256Of(asset.sha256)
  const byteSize = integerOf(asset.byteSize, 1, Number.MAX_SAFE_INTEGER)
  if (!assetId || !versionId || !name || !fileName || !sha256 || byteSize === undefined) {
    throw new AnimationError('ANIMATION_ASSET_UNSUPPORTED', '动画素材缺少有效版本信息')
  }
  return {
    assetId,
    versionId,
    name,
    kind: 'image',
    contentType: type,
    fileName,
    sha256,
    byteSize,
  }
}

function templateMetaOf(input: BuildAnimationSnapshotInput['template']): SnapshotTemplateMeta {
  const template: SnapshotTemplateMeta = {
    templateId: nonEmptyText(input.templateId, 128) ?? '',
    version: integerOf(input.version, 1, Number.MAX_SAFE_INTEGER) ?? 0,
    name: nonEmptyText(input.name, 200) ?? '',
    snapshotHash: sha256Of(input.snapshotHash) ?? '',
  }
  const fields = [template.templateId, template.version, template.name, template.snapshotHash]
  if (fields.some((value) => !value)) {
    throw new AnimationError('ANIMATION_TEMPLATE_INVALID', '模板信息不完整')
  }
  return template
}

export function buildAnimationSnapshot(input: BuildAnimationSnapshotInput): AnimationSnapshotPayload {
  const { recipe, document } = parseAnimationTemplateDocument(input.snapshot)
  const hash = parseTemplateSnapshot(document).snapshotHash
  if (hash !== input.template.snapshotHash) {
    throw new AnimationError('ANIMATION_TEMPLATE_INVALID', '模板摘要校验失败')
  }
  const template = templateMetaOf(input.template)
  const type = animationImageType(input.asset.contentType)
  if (!type) throw new AnimationError('ANIMATION_ASSET_UNSUPPORTED', '动画素材仅支持 PNG 或 JPEG 图片')
  const asset = assetSnapshotOf(input.asset, type)
  const timeline = timelineOf(input.output, recipe)
  return assembleSnapshot({ recipe, document, template, asset, timeline, look: input.look })
}
