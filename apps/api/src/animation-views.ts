import { AnimationError } from './animation/errors.js'
import { findAnimationRecipe } from './animation/recipes.js'
import { validateAnimationSnapshot } from './animation/snapshot.js'
import type {
  AnimationLook,
  AnimationRenderRecord,
  AnimationSnapshotPayload,
  AnimationSnapshotRecord,
} from './animation/types.js'
import type { AnimationPlayback } from './animation-platform.service.js'
import type { RenderManifest } from './render/engine-types.js'

function validatedSnapshotOf(record: AnimationSnapshotRecord): AnimationSnapshotPayload {
  const { payload, digest } = validateAnimationSnapshot(record.snapshot)
  if (digest !== record.snapshotDigest) {
    throw new AnimationError('ANIMATION_SNAPSHOT_INVALID', '动画快照摘要不一致')
  }
  return payload
}

export function lookView(look: AnimationLook) {
  const { palette, captions, motions, editorRevision } = look
  return {
    palette,
    captions,
    motions,
    editorRevision,
    subtitleCount: look.subtitles?.length ?? 0,
    illustrations:
      look.illustrations?.map(({ nodeId, instance, fromFrame, toFrame, hidden }) => ({
        nodeId,
        instance,
        fromFrame,
        toFrame,
        hidden: Boolean(hidden),
      })) ?? [],
  }
}
export function snapshotView(record: AnimationSnapshotRecord): Record<string, unknown> {
  const payload = validatedSnapshotOf(record)
  const recipe = findAnimationRecipe(payload.recipe.id, payload.recipe.version)
  return {
    snapshotId: record.id,
    snapshotDigest: record.snapshotDigest,
    createdAt: record.createdAt,
    createdByUserId: record.createdByUserId,
    formatVersion: payload.formatVersion,
    recipe: { id: payload.recipe.id, version: payload.recipe.version, label: recipe?.label ?? '' },
    engine: payload.engine,
    renderTemplate: payload.renderTemplate,
    effect: payload.effect,
    title: payload.title,
    font: payload.font,
    audio: payload.look?.original ? { mode: 'source' } : payload.audio,
    ...(payload.look ? { look: lookView(payload.look) } : {}),
    input: payload.input,
    timeline: payload.timeline,
    timeoutMs: payload.timeoutMs,
    template: {
      templateId: payload.template.templateId,
      version: payload.template.version,
      name: payload.template.name,
      kind: payload.template.kind,
      snapshotHash: payload.template.snapshotHash,
      snapshot: payload.template.snapshot,
    },
  }
}

export function renderView(
  record: AnimationRenderRecord,
  playback?: AnimationPlayback,
): Record<string, unknown> {
  const manifest: RenderManifest = record.manifest
  return {
    renderId: record.id,
    snapshotId: record.snapshotId,
    snapshotDigest: record.snapshotDigest,
    mode: record.mode,
    recipeDigest: record.recipeDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes,
    fileName: record.fileName,
    template: manifest.template,
    versions: manifest.versions,
    input: manifest.input,
    output: manifest.output,
    manifest,
    verification: record.verification,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    ...(manifest.font === undefined ? {} : { font: manifest.font }),
    ...(playback === undefined ? {} : { playback }),
  }
}
