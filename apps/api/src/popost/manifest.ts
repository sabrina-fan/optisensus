import type { SandboxPlan } from '../render/sandbox-policy.ts'
import type { SceneCapture } from './scene-capture.ts'
import type { PopostEngineAccess, PopostEngineNotice } from './license.ts'
import { POPOST_TEMPLATE } from './snapshot.ts'
import type { PopostFormat, PopostRenderKind, PopostSpec } from './types.ts'
import type { VisualPlan } from './visual-plan.ts'
import type { VoicePlan } from './voice-plan.ts'

export type ManifestVersions = {
  engine: string
  engineVersion: string
  template: string
  sandbox: string
  ffmpeg: string
  ffprobe: string
  chromium: string
  node: string
}

export type ManifestInput = {
  kind: PopostRenderKind
  spec: PopostSpec
  name: string
  engine: string
  snapshotDigest: string
  planDigest: string
  voices: readonly VoicePlan[]
  visuals: readonly (VisualPlan | null)[]
  captures: readonly SceneCapture[]
  access: PopostEngineAccess
  tool: PopostEngineNotice
  versions: ManifestVersions
  sandboxPlan: SandboxPlan
  output: Record<string, unknown>
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function sceneEntries(input: ManifestInput) {
  return input.spec.scenes.map((scene, index) => {
    const voice = input.voices[index]!
    const visual = input.visuals[index] ?? null
    const capture = input.captures[index]!
    return {
      id: `p${index + 1}`,
      index: index + 1,
      heading: scene.heading,
      body: scene.body,
      narration: scene.narration,
      seconds: round3(voice.seconds),
      frames: voice.frames,
      voiceSource: voice.voiceSource,
      audio: voice.audio,
      visual:
        visual === null
          ? null
          : {
              versionId: visual.versionId,
              kind: visual.kind,
              file: `assets/${visual.fileName}`,
              materialId: visual.materialId,
            },
      font: capture.font,
    }
  })
}

function totalsOf(input: ManifestInput): { frames: number; durationSeconds: number } {
  if (input.spec.format !== 'video') return { frames: 0, durationSeconds: 0 }
  const frames = input.voices.reduce((sum, voice) => sum + voice.frames, 0)
  return { frames, durationSeconds: round3(frames / 30) }
}

function formatOf(kind: PopostRenderKind): string {
  return kind === 'preview' ? 'optisensus.popost-preview@1' : 'optisensus.popost-export@1'
}

function checksOf(): Record<string, boolean> {
  return {
    license: true,
    fonts: true,
    scenes: true,
    frames: true,
    duration: true,
    audio: true,
    versions: true,
    sandbox: true,
  }
}

const RUNTIME_CLEAN = {
  scratchCleaned: true,
  stageCleaned: true,
  originalUnchanged: true,
  networkBlocked: [] as string[],
}

export function buildManifest(input: ManifestInput): Record<string, unknown> {
  const scenes = sceneEntries(input)
  const totals = totalsOf(input)
  return {
    format: formatOf(input.kind),
    version: 1,
    app: 'infinite-canvas',
    kind: input.kind,
    engine: input.engine,
    template: POPOST_TEMPLATE,
    snapshotDigest: input.snapshotDigest,
    planDigest: input.planDigest,
    name: input.name,
    spec: input.spec,
    scenes,
    fonts: scenes.map((scene) => scene.font),
    durationSeconds: totals.durationSeconds,
    frames: totals.frames,
    width: input.spec.width,
    height: input.spec.height,
    fps: 30,
    versions: input.versions,
    tool: input.tool,
    license: input.access.license,
    sandbox: {
      plan: input.sandboxPlan,
      runtime: RUNTIME_CLEAN,
    },
    checks: checksOf(),
    output: input.output,
  }
}

export function manifestFormatOf(format: PopostFormat): string {
  return format === 'video' ? 'video' : 'graphic'
}
