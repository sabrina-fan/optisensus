import type { RenderFragmentCheck } from './ast.ts'
import type { FontCheckResult } from './card-template.ts'
import type { VerifiedInput } from './input.ts'
import type { EngineAccess, RenderApprovals, RenderEngineId } from './license.ts'
import type { OutputSummary } from './media.ts'
import type { RenderRecipe } from './recipe.ts'
import type { SandboxPlan } from './sandbox-policy.ts'
import type { RenderTemplate } from './templates.ts'

export type RenderToolPaths = {
  ffmpegPath?: string
  ffprobePath?: string
  chromiumPath?: string
}

type RenderRuntimeOptions = {
  approvals?: RenderApprovals
  tools?: RenderToolPaths
}

export type PreflightOptions = RenderRuntimeOptions & {
  recipe: unknown
  inputsRoot: string
}

export type RenderOptions = PreflightOptions & {
  lookMedia?: ReadonlyMap<string, Buffer> | undefined
  outputPath: string
  scratchRoot?: string
}

export type PreflightResult = {
  status: 'allowed'
  recipeDigest: string
  engine: RenderEngineId
  license: EngineAccess
  template: { id: string; version: number; label: string; description: string }
  versions: { recipe: string; template: string; engine: RenderEngineId; sandbox: string }
  input: { path: string; sha256: string; bytes: number; kind: RenderRecipe['input']['kind'] }
  inputMedia?: {
    durationSeconds: number
    video: { codec: string; width: number; height: number; frameRate: number }
    audio: { codec: string; sampleRate: number; channels: number } | null
  }
  output: {
    width: number
    height: number
    fps: number
    frames: number
    durationSeconds: number
    video: { codec: 'h264'; pixelFormat: 'yuv420p' }
    audio: { codec: 'aac'; sampleRate: 48000; channels: 2; mode: RenderRecipe['audio']['mode'] }
  }
  font?: { family: string; license: string; approved: true }
  fragment?: { sha256: string; fingerprint: string; validated: true; executed: false }
  sandbox: SandboxPlan
  checks: {
    recipeVersion: true
    templateVersion: true
    inputSha256: true
    inputBytes: true
    inputKind: true
    license: true
    font: true
    fragment: true
    audio: true
    frames: true
    duration: true
    sandboxPolicy: true
  }
}

export type RenderManifest = {
  format: 'optisensus.render-manifest@1'
  version: 1
  ok: true
  layout?: RenderRecipe['layout']
  recipeDigest: string
  engine: RenderEngineId
  license: EngineAccess
  template: { id: string; version: number }
  versions: {
    recipe: string
    template: string
    engine: RenderEngineId
    engineVersion: string
    ffmpeg: string
    ffprobe: string
    chromium: string | null
    node: string
    sandbox: string
  }
  input: {
    path: string
    sha256: string
    bytes: number
    kind: RenderRecipe['input']['kind']
    unchanged: true
  }
  fragment?: { sha256: string; fingerprint: string; validated: true; executed: false }
  font?: FontCheckResult
  output: OutputSummary & { fileName: string; sha256: string; bytes: number }
  sandbox: {
    plan: SandboxPlan
    runtime: {
      envKeys: string[]
      scratchCleaned: true
      stageCleaned: true
      networkBlocked: string[]
      originalUnchanged: true
    }
  }
  checks: {
    recipeVersion: true
    templateVersion: true
    inputSha256: true
    inputBytes: true
    inputKind: true
    originalUnchanged: true
    font: true
    fragment: true
    frames: true
    audio: true
    duration: true
    versions: true
    tempFiles: true
    networkBlocked: true
  }
}

export type ResolvedTools = Required<RenderToolPaths>

export type PreparedRecipe = {
  recipe: RenderRecipe
  template: RenderTemplate
  digest: string
  license: EngineAccess
  fragment?: RenderFragmentCheck & { source: string }
}

export type EngineResult = {
  stagePath: string
  font?: FontCheckResult
  chromiumVersion: string | null
  networkBlocked: string[]
}

export type ManifestInput = {
  prepared: PreparedRecipe
  verified: VerifiedInput
  engineResult: EngineResult
  toolVersions: { ffmpeg: string; ffprobe: string }
  output: { summary: OutputSummary; bytes: Buffer; sha256: string }
  outputPath: string
  envKeys: string[]
}
