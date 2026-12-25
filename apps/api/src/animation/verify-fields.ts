import type { RenderManifest } from '../render/engine-types.ts'
import type { AnimationRenderPlan } from './snapshot.ts'
import { recordOf } from './values.ts'

const MANIFEST_CHECKS = [
  'recipeVersion',
  'templateVersion',
  'inputSha256',
  'inputBytes',
  'inputKind',
  'originalUnchanged',
  'font',
  'fragment',
  'frames',
  'audio',
  'duration',
  'versions',
  'tempFiles',
  'networkBlocked',
] as const

const DURATION_TOLERANCE = 0.15 + 1e-6

function nearDuration(actual: unknown, expected: number): boolean {
  return typeof actual === 'number' && Math.abs(actual - expected) <= DURATION_TOLERANCE
}

export function manifestChecksPass(manifest: RenderManifest): boolean {
  const checks = recordOf(manifest.checks)
  if (!checks || Object.keys(checks).length !== MANIFEST_CHECKS.length) return false
  return MANIFEST_CHECKS.every((key) => checks[key] === true)
}

export function timelineMatches(manifest: RenderManifest, plan: AnimationRenderPlan): boolean {
  const output = manifest.output
  const expected = plan.recipe.output
  return (
    output.width === expected.width &&
    output.height === expected.height &&
    output.fps === expected.fps &&
    output.frames === expected.frames &&
    nearDuration(output.durationSeconds, plan.payload.timeline.durationSeconds)
  )
}

export function inputMatches(manifest: RenderManifest, plan: AnimationRenderPlan): boolean {
  const input = manifest.input
  const expected = plan.recipe.input
  return (
    input.path === expected.path &&
    input.sha256 === expected.sha256 &&
    input.bytes === expected.bytes &&
    input.kind === expected.kind &&
    input.unchanged === true
  )
}

export function outputSpecMatches(manifest: RenderManifest, plan: AnimationRenderPlan): boolean {
  const output = manifest.output
  const audio = output.audio
  return (
    output.videoCodec === 'h264' &&
    output.pixelFormat === 'yuv420p' &&
    typeof output.fileName === 'string' &&
    output.fileName.length > 0 &&
    audio.mode === plan.recipe.audio.mode &&
    audio.codec === 'aac' &&
    audio.sampleRate === 48000 &&
    audio.channels === 2 &&
    nearDuration(audio.durationSeconds, plan.payload.timeline.durationSeconds)
  )
}

export function fontMatches(manifest: RenderManifest, plan: AnimationRenderPlan): boolean {
  const font = manifest.font
  if (!font || font.requested !== plan.recipe.font?.family) return false
  if (font.approved !== true || font.license !== plan.whitelist.font.license) return false
  if (!Array.isArray(font.rendered) || font.rendered.length === 0) return false
  return font.matched === true || (process.platform === 'darwin' && font.fallback === true)
}

export function licenseMatches(manifest: RenderManifest, plan: AnimationRenderPlan): boolean {
  const access = manifest.license
  return (
    access.engine === plan.recipe.engine &&
    access.license.approved === true &&
    access.license.state === 'approved' &&
    access.runtime.executable === true &&
    access.runtime.executed === false &&
    access.blockedCode === undefined
  )
}

export function sandboxMatches(manifest: RenderManifest): boolean {
  const sandbox = manifest.sandbox
  const runtime = sandbox.runtime
  return (
    recordOf(sandbox.plan) !== undefined &&
    runtime.scratchCleaned === true &&
    runtime.stageCleaned === true &&
    runtime.originalUnchanged === true &&
    manifest.checks.tempFiles === true &&
    manifest.checks.networkBlocked === true
  )
}

export function templateMatches(manifest: RenderManifest, plan: AnimationRenderPlan): boolean {
  return (
    manifest.template.id === plan.recipe.template.id &&
    manifest.template.version === plan.recipe.template.version &&
    manifest.versions.template === `${plan.recipe.template.id}@${plan.recipe.template.version}`
  )
}

export function effectMatches(manifest: RenderManifest, plan: AnimationRenderPlan): boolean {
  return (
    plan.payload.effect === plan.whitelist.effect.id &&
    manifest.template.id === plan.whitelist.renderTemplate.id &&
    manifest.template.version === plan.whitelist.renderTemplate.version
  )
}

export function outputFieldsMatch(a: RenderManifest, b: RenderManifest): boolean {
  const left = a.output
  const right = b.output
  return (
    left.width === right.width &&
    left.height === right.height &&
    left.fps === right.fps &&
    left.frames === right.frames &&
    left.videoCodec === right.videoCodec &&
    left.pixelFormat === right.pixelFormat &&
    left.audio.codec === right.audio.codec &&
    left.audio.sampleRate === right.audio.sampleRate &&
    left.audio.channels === right.audio.channels &&
    left.audio.mode === right.audio.mode
  )
}

export function inputFieldsMatch(a: RenderManifest, b: RenderManifest): boolean {
  const left = a.input
  const right = b.input
  return (
    left.path === right.path &&
    left.sha256 === right.sha256 &&
    left.bytes === right.bytes &&
    left.kind === right.kind
  )
}
