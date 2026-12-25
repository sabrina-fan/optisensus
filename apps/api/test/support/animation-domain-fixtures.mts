import assert from 'node:assert/strict'
import { AnimationError } from '../../src/animation/errors.ts'
import {
  buildAnimationSnapshot,
  renderPlanForSnapshot,
  type AnimationRenderPlan,
} from '../../src/animation/snapshot.ts'
import type { AnimationRenderRecord } from '../../src/animation/types.ts'
import { sha256Hex, verifyAnimationRender } from '../../src/animation/verify.ts'
import type { RenderManifest } from '../../src/render/engine-types.ts'
import { parseTemplateSnapshot } from '../../src/templates/snapshot.ts'

export const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x11, 0x22])
export const PNG_SHA = sha256Hex(PNG_BYTES)

export function templateDocument(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 'optisensus.animation-template@1',
    recipe: { id: 'card-motion', version: 1 },
    effect: 'motion-bar',
    title: '合成标题',
    font: { family: 'Noto Sans CJK SC' },
    audio: { mode: 'silent' },
    ...overrides,
  }
}

export function templateInput(overrides: Record<string, unknown> = {}) {
  const snapshot = templateDocument(overrides)
  const { snapshotHash } = parseTemplateSnapshot(snapshot)
  return {
    template: { templateId: 'tpl_animation_1', version: 1, name: '合成动画模板', snapshotHash },
    snapshot,
  }
}

export const ASSET = {
  assetId: 'ast_anim_1',
  versionId: 'av_anim_1',
  name: '合成图片',
  contentType: 'image/png',
  fileName: 'source.png',
  sha256: PNG_SHA,
  byteSize: PNG_BYTES.length,
}

export const OUTPUT = { width: 320, height: 180, fps: 10, frames: 5 }

export function snapshotPayload(
  overrides: { output?: typeof OUTPUT; template?: Record<string, unknown> } = {},
) {
  const binding = templateInput(overrides.template ?? {})
  return buildAnimationSnapshot({
    template: binding.template,
    snapshot: binding.snapshot,
    asset: ASSET,
    output: overrides.output ?? OUTPUT,
  })
}

export function throwsAnimation(fn: () => unknown, code: string): void {
  assert.throws(
    () => fn(),
    (error: unknown) => error instanceof AnimationError && error.code === code,
  )
}

function manifestLicense(plan: AnimationRenderPlan): RenderManifest['license'] {
  return {
    engine: plan.recipe.engine,
    license: {
      approved: true,
      state: 'approved',
      basis: 'test',
      evidenceRef: 'MP-007',
      telemetry: 'not-required',
    },
    runtime: { implemented: true, available: true, executable: true, executed: false },
  }
}

function manifestVersions(plan: AnimationRenderPlan): RenderManifest['versions'] {
  return {
    recipe: 'optisensus.render-recipe@1',
    template: `${plan.recipe.template.id}@${plan.recipe.template.version}`,
    engine: plan.recipe.engine,
    engineVersion: 'test',
    ffmpeg: 'test',
    ffprobe: 'test',
    chromium: 'test',
    node: 'test',
    sandbox: 'test',
  }
}

function manifestFont(plan: AnimationRenderPlan): NonNullable<RenderManifest['font']> {
  const family = plan.recipe.font!.family
  return {
    requested: family,
    rendered: [family],
    matched: true,
    fallback: false,
    approved: true,
    license: plan.whitelist.font.license,
  }
}

function manifestOutput(
  plan: AnimationRenderPlan,
  bytes: Buffer,
  duration: number,
): RenderManifest['output'] {
  return {
    width: plan.recipe.output.width,
    height: plan.recipe.output.height,
    fps: plan.recipe.output.fps,
    frames: plan.recipe.output.frames,
    durationSeconds: duration,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    audio: {
      codec: 'aac',
      sampleRate: 48000,
      channels: 2,
      durationSeconds: duration,
      mode: 'silent',
    },
    fileName: 'animation-preview.mp4',
    sha256: sha256Hex(bytes),
    bytes: bytes.length,
  }
}

function manifestSandbox(): RenderManifest['sandbox'] {
  return {
    plan: { profile: 'test' } as unknown as RenderManifest['sandbox']['plan'],
    runtime: {
      envKeys: ['PATH'],
      scratchCleaned: true,
      stageCleaned: true,
      networkBlocked: ['HTTP_PROXY'],
      originalUnchanged: true,
    },
  }
}

function manifestChecks(): RenderManifest['checks'] {
  return {
    recipeVersion: true,
    templateVersion: true,
    inputSha256: true,
    inputBytes: true,
    inputKind: true,
    originalUnchanged: true,
    font: true,
    fragment: true,
    frames: true,
    audio: true,
    duration: true,
    versions: true,
    tempFiles: true,
    networkBlocked: true,
  }
}

export function manifestFor(
  plan: ReturnType<typeof renderPlanForSnapshot>,
  bytes: Buffer,
  mutate: (manifest: RenderManifest) => void = () => undefined,
): RenderManifest {
  const duration = plan.payload.timeline.durationSeconds
  const manifest: RenderManifest = {
    format: 'optisensus.render-manifest@1',
    version: 1,
    ok: true,
    recipeDigest: plan.recipeDigest,
    engine: plan.recipe.engine,
    license: manifestLicense(plan),
    template: { id: plan.recipe.template.id, version: plan.recipe.template.version },
    versions: manifestVersions(plan),
    input: {
      path: plan.recipe.input.path,
      sha256: plan.recipe.input.sha256,
      bytes: plan.recipe.input.bytes,
      kind: 'image',
      unchanged: true,
    },
    font: manifestFont(plan),
    output: manifestOutput(plan, bytes, duration),
    sandbox: manifestSandbox(),
    checks: manifestChecks(),
  }
  mutate(manifest)
  return manifest
}

export function renderRecord(
  plan: ReturnType<typeof renderPlanForSnapshot>,
  mode: 'preview' | 'final',
  bytes: Buffer,
  mutateManifest?: (manifest: RenderManifest) => void,
): AnimationRenderRecord {
  const manifest = manifestFor(plan, bytes, mutateManifest)
  const verification = verifyAnimationRender({ plan, manifest, outputBytes: bytes })
  return {
    id: `anr_${mode}`,
    scope: {
      workspaceId: 'ws_1',
      ownerNamespace: 'ns_1',
      workbench: 'cy',
      projectId: 'proj_1',
    },
    snapshotId: 'ans_1',
    snapshotDigest: plan.snapshotDigest,
    mode,
    recipeDigest: plan.recipeDigest,
    outputVersionId: `av_out_${mode}`,
    outputSha256: sha256Hex(bytes),
    outputBytes: bytes.length,
    fileName: manifest.output.fileName,
    manifest,
    verification,
    createdByUserId: 'user_1',
    createdAt: '2026-12-24T00:00:00.000Z',
  }
}
