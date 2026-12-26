import type {
  CreationRunRecord,
  FreeFragmentCheck,
  FreeModelOutput,
  StudioCreationExport,
} from './books/creation-types.js'
import { rhythmFromScenes } from './books/creation-follow.js'
import type { StudioDraft, StudioScene } from './books/studio.js'
import type { FreeSandboxOutput } from './render/free-sandbox.js'
import { sha256Hex } from './book-http-support.js'

export function freeAstOf(check: FreeFragmentCheck): Record<string, unknown> {
  return {
    fingerprint: check.fingerprint,
    digest: check.digest,
    bytes: check.bytes,
    nodes: check.nodes,
    exports: [...check.exports],
  }
}

export function freeSceneOf(draft: StudioDraft, output: FreeModelOutput, frames: number): StudioScene {
  return {
    id: 'scene-1',
    from: 0,
    to: frames,
    title: output.name,
    text: draft.script,
    tokens: [],
    motion: 'free-canvas',
    reason: output.concept.slice(0, 160),
    page: draft.pageRefs[0] ?? 1,
    media: null,
  }
}

function freeSummaryOf(
  draft: StudioDraft,
  output: FreeModelOutput,
  rendered: FreeSandboxOutput,
  styleId: string,
  sha256: string,
): StudioCreationExport['summary'] {
  const locked = draft.locked!
  return {
    title: output.name,
    styleId,
    styleName: '自由画布',
    layout: 0,
    layoutName: '自由画布',
    scenes: draft.scenes.length || 1,
    frames: locked.frames,
    duration: rendered.duration,
    fps: locked.fps,
    sha256,
  }
}

type FreeExportInput = {
  run: CreationRunRecord
  draft: StudioDraft
  scene: StudioScene
  output: FreeModelOutput
  rendered: FreeSandboxOutput
  confirmation: Record<string, unknown>
  invocationId: string
  usage: Record<string, unknown> | null
  brief: string
}

function freeExportOf(input: FreeExportInput): StudioCreationExport {
  const styleId = String(input.run.styleId ?? 'FREE')
  const sha256 = sha256Hex(input.rendered.bytes)
  const rhythm = rhythmFromScenes(
    input.draft.scenes.length ? input.draft.scenes : [input.scene],
    input.draft.locked!.frames,
    input.draft.locked!.fps,
  )
  return {
    runId: input.run.id,
    mode: 'free',
    styleId,
    styleName: '自由画布',
    layout: 0,
    layoutName: '自由画布',
    reason: typeof input.run.plan.reason === 'string' ? input.run.plan.reason : '',
    seed: typeof input.run.plan.seed === 'string' ? input.run.plan.seed : '',
    brief: input.brief,
    batchId: input.run.batchId,
    batchIndex: input.run.batchIndex,
    rhythm,
    summary: freeSummaryOf(input.draft, input.output, input.rendered, styleId, sha256),
    free: {
      model: input.run.model,
      billing: input.run.billing,
      confirmation: input.confirmation,
      attempts: input.confirmation.attempts,
      repairs: Array.isArray(input.confirmation.attempts) ? input.confirmation.attempts.length - 1 : 0,
      invocationId: input.invocationId,
      usage: input.usage,
      output: { name: input.output.name, concept: input.output.concept, ...input.output.direction },
      ast: freeAstOf(input.output.check),
      sandbox: input.rendered.evidence,
      artifact: {
        sha256,
        duration: input.rendered.duration,
        frames: input.rendered.frames,
        width: input.rendered.width,
        height: input.rendered.height,
        fps: input.rendered.fps,
      },
    },
  }
}

export function buildFreeExport(input: FreeExportInput): StudioCreationExport {
  return freeExportOf(input)
}

type FreeRunRenderInput = {
  exportId: string
  output: FreeModelOutput
  rendered: FreeSandboxOutput
  invocationId: string
  usage: Record<string, unknown> | null
  creation: StudioCreationExport
  model: Record<string, unknown> | null
  billing: Record<string, unknown> | null
}

export function freeRunRenderOf(input: FreeRunRenderInput): Record<string, unknown> {
  return {
    stage: 'completed',
    attempts: input.creation.free?.attempts,
    repairs: input.creation.free?.repairs,
    exportId: input.exportId,
    ast: freeAstOf(input.output.check),
    sandbox: input.rendered.evidence,
    invocationId: input.invocationId,
    usage: input.usage,
    output: { name: input.output.name, concept: input.output.concept, ...input.output.direction },
    summary: input.creation.summary,
    rhythm: input.creation.rhythm,
    artifact: {
      sha256: sha256Hex(input.rendered.bytes),
      duration: input.rendered.duration,
      frames: input.rendered.frames,
      width: input.rendered.width,
      height: input.rendered.height,
      fps: input.rendered.fps,
    },
    model: input.model,
    billing: input.billing,
  }
}
