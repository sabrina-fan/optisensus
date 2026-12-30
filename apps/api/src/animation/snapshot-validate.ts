import { AnimationError } from './errors.ts'
import { findAnimationRecipe, type AnimationRecipe } from './recipes.ts'
import { parseAnimationTemplateDocument } from './template-contract.ts'
import type { AnimationAssetSnapshot, AnimationSnapshotPayload, AnimationTemplateDocument } from './types.ts'
import {
  animationImageType,
  animationInputPath,
  identifierOf,
  integerOf,
  nonEmptyText,
  normalizedContentType,
  sha256Of,
} from './values.ts'
import { isRenderError } from '../render/errors.ts'
import { parseRecipe, recipeDigest, RENDER_RECIPE_FORMAT, type RenderRecipe } from '../render/recipe.ts'
import { parseTemplateSnapshot } from '../templates/snapshot.ts'
import {
  assembleSnapshot,
  requiredField,
  snapshotDigestOf,
  snapshotInvalid,
  timelineOf,
  validAssetSnapshot,
  type SnapshotTemplateMeta,
} from './snapshot-core.ts'
import { parseStoredShape, type RawSnapshot } from './snapshot-stored.ts'

function whitelistedRecipe(raw: RawSnapshot): AnimationRecipe {
  const recipe = findAnimationRecipe(raw.recipe.id, raw.recipe.version)
  if (!recipe) throw new AnimationError('ANIMATION_RECIPE_FORBIDDEN', '动画配方未获授权')
  const authorized =
    raw.engine === recipe.engine &&
    raw.renderTemplate.id === recipe.renderTemplate.id &&
    raw.renderTemplate.version === recipe.renderTemplate.version &&
    raw.effect === recipe.effect.id &&
    raw.font.family === recipe.font.family &&
    raw.audio.mode === recipe.audio.mode
  if (!authorized) throw new AnimationError('ANIMATION_RECIPE_FORBIDDEN', '动画配方未获授权')
  if (raw.timeoutMs !== recipe.timeoutMs) snapshotInvalid()
  return recipe
}

function parseSnapshotTemplate(raw: RawSnapshot): ReturnType<typeof parseAnimationTemplateDocument> {
  try {
    return parseAnimationTemplateDocument(raw.template.snapshot)
  } catch (error) {
    if (error instanceof AnimationError && error.code === 'ANIMATION_RECIPE_FORBIDDEN') throw error
    snapshotInvalid('动画快照模板内容无效')
  }
}

function templateConsistent(
  parsed: ReturnType<typeof parseAnimationTemplateDocument>,
  raw: RawSnapshot,
  recipe: AnimationRecipe,
): boolean {
  const { document } = parsed
  const checks = [
    parsed.recipe.id === recipe.id,
    parsed.recipe.version === recipe.version,
    document.effect === raw.effect,
    document.title === raw.title,
    document.font.family === raw.font.family,
    document.audio.mode === raw.audio.mode,
  ]
  return checks.every(Boolean)
}

function parsedTemplateOf(
  raw: RawSnapshot,
  recipe: AnimationRecipe,
): {
  document: AnimationTemplateDocument
  meta: SnapshotTemplateMeta
} {
  const parsed = parseSnapshotTemplate(raw)
  if (!templateConsistent(parsed, raw, recipe)) snapshotInvalid('动画快照模板与参数不一致')
  if (parseTemplateSnapshot(parsed.document).snapshotHash !== raw.template.snapshotHash) {
    snapshotInvalid('动画快照模板摘要不一致')
  }
  return {
    document: parsed.document,
    meta: {
      templateId: raw.template.templateId,
      version: raw.template.version,
      name: raw.template.name,
      snapshotHash: raw.template.snapshotHash,
    },
  }
}

function assetFromRaw(raw: RawSnapshot, recipe: AnimationRecipe): AnimationAssetSnapshot {
  const source = raw.input.asset
  const contentType = animationImageType(source.contentType)
  if (!contentType) {
    throw new AnimationError('ANIMATION_ASSET_UNSUPPORTED', '动画素材仅支持 PNG 或 JPEG 图片')
  }
  if (raw.input.path !== animationInputPath(contentType)) snapshotInvalid('动画快照素材路径不一致')
  const invalidMessage = '动画快照素材信息无效'
  const assetId = requiredField(identifierOf(source.assetId), invalidMessage)
  const versionId = requiredField(identifierOf(source.versionId), invalidMessage)
  const name = requiredField(nonEmptyText(source.name, 255), invalidMessage)
  const fileName = requiredField(nonEmptyText(source.fileName, 255), invalidMessage)
  const sha256 = requiredField(sha256Of(source.sha256), invalidMessage)
  const byteSize = requiredField(integerOf(source.byteSize, 1, Number.MAX_SAFE_INTEGER), invalidMessage)
  const invalid = [
    source.kind !== 'image',
    normalizedContentType(String(source.contentType)) !== contentType,
  ].some(Boolean)
  if (invalid) snapshotInvalid(invalidMessage)
  const asset: AnimationAssetSnapshot = {
    assetId,
    versionId,
    name,
    kind: 'image',
    contentType,
    fileName,
    sha256,
    byteSize,
  }
  validAssetSnapshot(asset, recipe)
  return asset
}

type ValidatedAnimationSnapshot = {
  payload: AnimationSnapshotPayload
  digest: string
}

export function validateAnimationSnapshot(value: unknown): ValidatedAnimationSnapshot {
  const raw = parseStoredShape(value)
  const recipe = whitelistedRecipe(raw)
  const { document, meta } = parsedTemplateOf(raw, recipe)
  const asset = assetFromRaw(raw, recipe)
  const timeline = timelineOf(raw.timeline, recipe)
  if (timeline.durationSeconds !== raw.timeline.durationSeconds) {
    snapshotInvalid('动画快照时长不一致')
  }
  const assembled = assembleSnapshot({ recipe, document, template: meta, asset, timeline, look: raw.look })
  const digest = snapshotDigestOf(assembled)
  if (digest !== snapshotDigestOf(value)) snapshotInvalid('动画快照内容不一致')
  return { payload: assembled, digest }
}

export type AnimationRenderPlan = {
  payload: AnimationSnapshotPayload
  snapshotDigest: string
  whitelist: AnimationRecipe
  recipe: RenderRecipe
  recipeDigest: string
}

function renderRecipeFromPlan(
  payload: AnimationSnapshotPayload,
  whitelist: AnimationRecipe,
  layout?: RenderRecipe['layout'],
): RenderRecipe {
  const candidate: RenderRecipe = {
    format: RENDER_RECIPE_FORMAT,
    version: 1,
    engine: whitelist.engine,
    template: { id: whitelist.renderTemplate.id, version: whitelist.renderTemplate.version },
    input: {
      path: payload.input.path,
      sha256: payload.input.asset.sha256,
      bytes: payload.input.asset.byteSize,
      kind: 'image',
    },
    output: {
      width: payload.timeline.width,
      height: payload.timeline.height,
      fps: payload.timeline.fps,
      frames: payload.timeline.frames,
    },
    audio: { mode: payload.look?.original ? 'source' : whitelist.audio.mode },
    ...(payload.look ? { look: payload.look } : {}),
    timeoutMs: whitelist.timeoutMs,
    font: { family: whitelist.font.family },
    title: payload.title,
    ...(layout ? { layout } : {}),
  }
  try {
    return parseRecipe(candidate)
  } catch (error) {
    if (isRenderError(error) && isForbiddenRenderError(error.code)) {
      throw new AnimationError('ANIMATION_RECIPE_FORBIDDEN', '动画配方未获授权')
    }
    snapshotInvalid('动画快照无法派生渲染配方')
  }
}

function isForbiddenRenderError(code: string): boolean {
  return (
    code === 'RENDER_LICENSE_BLOCKED' ||
    code === 'RENDER_FONT_FORBIDDEN' ||
    code === 'RENDER_TEMPLATE_INVALID' ||
    code === 'RENDER_ENGINE_UNAVAILABLE'
  )
}

export function renderPlanForSnapshot(
  value: unknown,
  expectedDigest?: string,
  layout?: RenderRecipe['layout'],
): AnimationRenderPlan {
  const { payload, digest } = validateAnimationSnapshot(value)
  if (expectedDigest !== undefined && expectedDigest !== digest) {
    snapshotInvalid('动画快照摘要不一致')
  }
  const whitelist = findAnimationRecipe(payload.recipe.id, payload.recipe.version)
  if (!whitelist) throw new AnimationError('ANIMATION_RECIPE_FORBIDDEN', '动画配方未获授权')
  const recipe = renderRecipeFromPlan(payload, whitelist, layout)
  return {
    payload,
    snapshotDigest: digest,
    whitelist,
    recipe,
    recipeDigest: recipeDigest(recipe),
  }
}
