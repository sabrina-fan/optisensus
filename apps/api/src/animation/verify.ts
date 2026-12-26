import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import type { RenderManifest } from '../render/engine-types.ts'
import { recipeDigest, RENDER_RECIPE_FORMAT } from '../render/recipe.ts'
import { snapshotDigestOf, type AnimationRenderPlan } from './snapshot.ts'
import {
  effectMatches,
  fontMatches,
  inputFieldsMatch,
  inputMatches,
  licenseMatches,
  manifestChecksPass,
  outputFieldsMatch,
  outputSpecMatches,
  sandboxMatches,
  templateMatches,
  timelineMatches,
} from './verify-fields.ts'
import type {
  AnimationConsistency,
  AnimationConsistencyCheck,
  AnimationRenderComparison,
  AnimationRenderRecord,
  AnimationVerification,
  AnimationVerificationCheck,
} from './types.ts'

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function safeCheck(check: () => boolean): boolean {
  try {
    return check() === true
  } catch {
    return false
  }
}

type StoredRecordCheck = {
  snapshotDigest: string
  recipeDigest: string
  outputSha256: string
  outputBytes: number
  verificationOk: boolean
}

export type VerifyAnimationInput = {
  plan: AnimationRenderPlan
  manifest: RenderManifest
  outputBytes: Buffer
  storedRecord?: StoredRecordCheck
}

function storedRecordMatches(
  stored: StoredRecordCheck | undefined,
  plan: AnimationRenderPlan,
  actualSha: string,
  actualBytes: number,
): boolean {
  if (!stored) return true
  return (
    stored.snapshotDigest === plan.snapshotDigest &&
    stored.recipeDigest === plan.recipeDigest &&
    stored.outputSha256 === actualSha &&
    stored.outputBytes === actualBytes &&
    stored.verificationOk === true
  )
}

export function verifyAnimationRender(input: VerifyAnimationInput): AnimationVerification {
  const { plan, manifest, outputBytes } = input
  const actualSha = sha256Hex(outputBytes)
  const actualBytes = outputBytes.length
  const checks: Record<AnimationVerificationCheck, boolean> = {
    snapshotDigest: safeCheck(() => snapshotDigestOf(plan.payload) === plan.snapshotDigest),
    manifest: safeCheck(
      () =>
        manifest.format === 'optisensus.render-manifest@1' &&
        manifest.version === 1 &&
        manifest.ok === true &&
        manifestChecksPass(manifest),
    ),
    renderRecipeDigest: safeCheck(
      () =>
        isDeepStrictEqual(manifest.layout, plan.recipe.layout) &&
        manifest.recipeDigest === plan.recipeDigest &&
        recipeDigest(plan.recipe) === plan.recipeDigest,
    ),
    recipeVersion: safeCheck(() => manifest.versions.recipe === RENDER_RECIPE_FORMAT),
    engine: safeCheck(
      () => manifest.engine === plan.recipe.engine && manifest.license.engine === plan.recipe.engine,
    ),
    templateVersion: safeCheck(() => templateMatches(manifest, plan)),
    effect: safeCheck(() => effectMatches(manifest, plan)),
    input: safeCheck(() => inputMatches(manifest, plan)),
    timeline: safeCheck(() => timelineMatches(manifest, plan)),
    output: safeCheck(() => outputSpecMatches(manifest, plan)),
    outputBytes: safeCheck(
      () => actualBytes === manifest.output.bytes && actualSha === manifest.output.sha256,
    ),
    audio: safeCheck(() => outputSpecMatches(manifest, plan)),
    font: safeCheck(() => fontMatches(manifest, plan)),
    fragment: safeCheck(
      () =>
        manifest.fragment === undefined &&
        plan.recipe.fragment === undefined &&
        manifest.checks.fragment === true,
    ),
    sandbox: safeCheck(() => sandboxMatches(manifest)),
    license: safeCheck(() => licenseMatches(manifest, plan)),
    storedRecord: safeCheck(() => storedRecordMatches(input.storedRecord, plan, actualSha, actualBytes)),
  }
  const keys = Object.keys(checks) as AnimationVerificationCheck[]
  const failures = keys.filter((key) => !checks[key])
  return {
    ok: failures.length === 0,
    snapshotDigest: plan.snapshotDigest,
    recipeDigest: plan.recipeDigest,
    outputSha256: actualSha,
    outputBytes: actualBytes,
    checks,
    failures,
  }
}

function recordMatches(
  record: AnimationRenderRecord,
  plan: AnimationRenderPlan,
  snapshotId: string,
): boolean {
  const verification = record.verification
  return (
    record.snapshotId === snapshotId &&
    record.snapshotDigest === plan.snapshotDigest &&
    record.recipeDigest === plan.recipeDigest &&
    verification.ok === true &&
    verification.failures.length === 0 &&
    verification.snapshotDigest === plan.snapshotDigest &&
    verification.recipeDigest === plan.recipeDigest
  )
}

function digestMatches(record: AnimationRenderRecord, plan: AnimationRenderPlan): boolean {
  const manifest = record.manifest
  const verification = record.verification
  return (
    verification.outputSha256 === record.outputSha256 &&
    verification.outputBytes === record.outputBytes &&
    Object.values(verification.checks).every((value) => value === true) &&
    manifest.recipeDigest === plan.recipeDigest &&
    manifest.output.sha256 === record.outputSha256 &&
    manifest.output.bytes === record.outputBytes
  )
}

function renderSelfConsistent(
  record: AnimationRenderRecord,
  plan: AnimationRenderPlan,
  snapshotId: string,
): boolean {
  const manifest = record.manifest
  return (
    recordMatches(record, plan, snapshotId) &&
    digestMatches(record, plan) &&
    templateMatches(manifest, plan) &&
    inputMatches(manifest, plan) &&
    timelineMatches(manifest, plan) &&
    outputSpecMatches(manifest, plan) &&
    fontMatches(manifest, plan) &&
    licenseMatches(manifest, plan)
  )
}

function comparisonOf(
  record: AnimationRenderRecord,
  payload: AnimationRenderPlan['payload'],
): AnimationRenderComparison {
  return {
    renderId: record.id,
    mode: record.mode,
    snapshotId: record.snapshotId,
    snapshotDigest: record.snapshotDigest,
    recipeDigest: record.recipeDigest,
    template: { id: record.manifest.template.id, version: record.manifest.template.version },
    effect: payload.effect,
    timeline: payload.timeline,
    inputSha256: record.manifest.input.sha256,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes,
    verificationOk: record.verification.ok,
    createdAt: record.createdAt,
  }
}

export type VerifyConsistencyInput = {
  snapshotId: string
  plan: AnimationRenderPlan
  preview: AnimationRenderRecord
  final: AnimationRenderRecord
}

type ConsistencyChecks = Record<AnimationConsistencyCheck, boolean>

function identityChecks(
  snapshotId: string,
  plan: AnimationRenderPlan,
  preview: AnimationRenderRecord,
  final: AnimationRenderRecord,
): Pick<
  ConsistencyChecks,
  'sameSnapshot' | 'sameRecipe' | 'sameTemplateVersion' | 'sameEffect' | 'sameTimeline'
> {
  const left = preview.manifest
  const right = final.manifest
  return {
    sameSnapshot: safeCheck(
      () =>
        preview.snapshotId === snapshotId &&
        final.snapshotId === snapshotId &&
        preview.snapshotDigest === plan.snapshotDigest &&
        final.snapshotDigest === plan.snapshotDigest,
    ),
    sameRecipe: safeCheck(
      () =>
        preview.recipeDigest === plan.recipeDigest &&
        final.recipeDigest === plan.recipeDigest &&
        left.recipeDigest === plan.recipeDigest &&
        right.recipeDigest === plan.recipeDigest,
    ),
    sameTemplateVersion: safeCheck(
      () =>
        templateMatches(left, plan) &&
        templateMatches(right, plan) &&
        left.versions.template === right.versions.template,
    ),
    sameEffect: safeCheck(
      () =>
        plan.payload.effect === plan.whitelist.effect.id &&
        effectMatches(left, plan) &&
        effectMatches(right, plan),
    ),
    sameTimeline: safeCheck(
      () =>
        timelineMatches(left, plan) &&
        timelineMatches(right, plan) &&
        left.output.width === right.output.width &&
        left.output.height === right.output.height &&
        left.output.fps === right.output.fps &&
        left.output.frames === right.output.frames,
    ),
  }
}

function outputChecks(
  snapshotId: string,
  plan: AnimationRenderPlan,
  preview: AnimationRenderRecord,
  final: AnimationRenderRecord,
): Pick<
  ConsistencyChecks,
  'sameInput' | 'sameOutputSpec' | 'sameOutput' | 'sameVersions' | 'previewVerified' | 'finalVerified'
> {
  const left = preview.manifest
  const right = final.manifest
  return {
    sameInput: safeCheck(
      () => inputMatches(left, plan) && inputMatches(right, plan) && inputFieldsMatch(left, right),
    ),
    sameOutputSpec: safeCheck(
      () => outputSpecMatches(left, plan) && outputSpecMatches(right, plan) && outputFieldsMatch(left, right),
    ),
    sameOutput: safeCheck(
      () =>
        preview.outputSha256 === final.outputSha256 &&
        preview.outputBytes === final.outputBytes &&
        preview.outputSha256 === left.output.sha256 &&
        final.outputSha256 === right.output.sha256 &&
        preview.outputBytes === left.output.bytes &&
        final.outputBytes === right.output.bytes &&
        preview.verification.outputSha256 === preview.outputSha256 &&
        final.verification.outputSha256 === final.outputSha256,
    ),
    sameVersions: safeCheck(
      () =>
        left.versions.recipe === right.versions.recipe &&
        left.versions.recipe === RENDER_RECIPE_FORMAT &&
        left.versions.engine === right.versions.engine &&
        left.versions.engine === plan.recipe.engine &&
        left.engine === right.engine &&
        left.engine === plan.recipe.engine,
    ),
    previewVerified: safeCheck(
      () => preview.mode === 'preview' && renderSelfConsistent(preview, plan, snapshotId),
    ),
    finalVerified: safeCheck(() => final.mode === 'final' && renderSelfConsistent(final, plan, snapshotId)),
  }
}

export function verifyAnimationConsistency(input: VerifyConsistencyInput): AnimationConsistency {
  const { snapshotId, plan, preview, final } = input
  const checks: ConsistencyChecks = {
    ...identityChecks(snapshotId, plan, preview, final),
    ...outputChecks(snapshotId, plan, preview, final),
  }
  const keys = Object.keys(checks) as AnimationConsistencyCheck[]
  const failures = keys.filter((key) => !checks[key])
  return {
    ok: failures.length === 0,
    snapshotId,
    snapshotDigest: plan.snapshotDigest,
    recipeDigest: plan.recipeDigest,
    template: {
      templateId: plan.payload.template.templateId,
      version: plan.payload.template.version,
      snapshotHash: plan.payload.template.snapshotHash,
    },
    effect: plan.payload.effect,
    timeline: plan.payload.timeline,
    checks,
    failures,
    preview: comparisonOf(preview, plan.payload),
    final: comparisonOf(final, plan.payload),
  }
}
