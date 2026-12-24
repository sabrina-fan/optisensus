import type { MarkupCode } from './mini-xml.ts'

export type PreviewDiagnostic = {
  code: MarkupCode | 'SVML_ASSET_MISSING' | 'SVML_BUILD_FAILED'
  message: string
}
export type PreviewRecipe = Record<string, string>
export type PreviewRecipes = Record<string, PreviewRecipe>
export type PreviewFrame = { id: string; left: number; top: number; right: number; bottom: number }
export type PreviewImage = { id: string; src: string }
export type PreviewPose = { at: string; y: number; opacity: number; easing: string }
export type PreviewClip = {
  id: string
  imageId: string
  imageSrc: string
  frameId: string
  frame: PreviewFrame
  slot: string
  treatment: string
  z: number
  fit: string
  motionId: string | undefined
}
export type PreviewTrack = { id: string; timelineId: string; clips: PreviewClip[] }
export type PreviewCounts = { units: number; assets: number; modules: number; outputCount: number }

export type PreviewProject = {
  sourceFile: string
  canvas: { id: string; width: number; height: number }
  clock: { id: string; frameRate: number }
  stillId: string
  normalizeId: string
  videoId: string
  timeline: { id: string; durationSeconds: number; frameCount: number }
  images: PreviewImage[]
  frames: Record<string, PreviewFrame>
  recipes: PreviewRecipes
  film: { id: string; appearance: string; background: string; trackIds: string[] }
  tracks: PreviewTrack[]
  motions: Record<string, PreviewPose[]>
  counts: PreviewCounts
}

export type PreviewCompileResult =
  | { ok: true; project: PreviewProject }
  | { ok: false; diagnostic: PreviewDiagnostic }
