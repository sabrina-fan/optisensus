import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildCanvasArchiveZip, type CanvasArchiveZipEntry } from '../canvas-archive-zip.ts'
import { PopostError } from './errors.ts'
import type { SceneCapture } from './scene-capture.ts'
import type { PopostScene, PopostSpec } from './types.ts'
import type { EncodedPage } from './video-encode.ts'
import type { VisualPlan } from './visual-plan.ts'
import type { VoicePlan } from './voice-plan.ts'

export type PackageInput = {
  manifest: Record<string, unknown>
  spec: PopostSpec
  voices: readonly VoicePlan[]
  visuals: readonly (VisualPlan | null)[]
  captures: readonly SceneCapture[]
  projectRoot: string
  pages: readonly EncodedPage[]
  movieBytes: Buffer | null
}

function canvasScene(scene: PopostScene): Record<string, unknown> {
  return {
    heading: scene.heading,
    body: scene.body,
    narration: scene.narration,
    seconds: scene.seconds,
  }
}

function canvasFiles(input: PackageInput): Record<string, unknown>[] {
  return input.spec.scenes.map((_, index) => {
    const visual = input.visuals[index] ?? null
    const voice = input.voices[index]!
    return {
      ...(visual === null ? {} : { visual: visual.fileName }),
      ...(voice.voiceSource === 'uploaded' && voice.wavFile !== null ? { audio: voice.wavFile } : {}),
    }
  })
}

function canvasJson(input: PackageInput): Record<string, unknown> {
  return {
    ...input.spec,
    scenes: input.spec.scenes.map(canvasScene),
    version: 1,
    files: canvasFiles(input),
  }
}

function segmentBase(visual: VisualPlan | null, htmlRelative: string): Record<string, unknown> {
  if (visual === null) return { scene: htmlRelative }
  const overlay = { scene: htmlRelative }
  if (visual.kind === 'video') {
    return { material: visual.materialId, fit: 'cover', overlay, audio: false }
  }
  return {
    material: visual.materialId,
    fit: 'cover',
    overlay,
    camera: { zoom: 0.045 },
  }
}

function videoMaterials(input: PackageInput): Record<string, unknown>[] {
  const materials: Record<string, unknown>[] = []
  input.spec.scenes.forEach((_, index) => {
    const voice = input.voices[index]!
    const visual = input.visuals[index] ?? null
    if (voice.audio !== null) {
      materials.push({ id: `voice-${index}`, file: `assets/voice-${index}.wav`, kind: 'audio' })
    }
    if (visual !== null) {
      materials.push({
        id: visual.materialId,
        file: `assets/${visual.fileName}`,
        kind: visual.kind,
      })
    }
  })
  if (input.voices[0]?.dub?.bed)
    materials.push({ id: 'reference-audio', file: 'assets/soundtrack.wav', kind: 'audio' })
  return materials
}

function videoTracks(input: PackageInput): Record<string, unknown>[] {
  const tracks: Record<string, unknown>[] = []
  input.spec.scenes.forEach((_, index) => {
    if (input.voices[index]!.audio === null) return
    tracks.push({
      id: `sound-${index}`,
      type: 'audio',
      material: `voice-${index}`,
      during: { segment: `p${index + 1}` },
    })
  })
  if (input.voices[0]?.dub?.bed)
    tracks.push({
      id: 'full-mix',
      type: 'audio',
      material: 'reference-audio',
      during: { segment: 'p1', through: 'p' + input.voices.length },
    })
  return tracks
}

function videoSegments(input: PackageInput): Record<string, unknown>[] {
  return input.spec.scenes.map((_, index) => {
    const voice = input.voices[index]!
    const visual = input.visuals[index] ?? null
    const capture = input.captures[index]!
    const transition =
      index > 0 && input.spec.style !== 'signal' ? { in: { transition: 'dissolve', frames: 7 } } : {}
    return {
      id: `p${index + 1}`,
      frames: voice.frames,
      base: segmentBase(visual, capture.htmlRelative),
      ...transition,
    }
  })
}

function videoJson(input: PackageInput): Record<string, unknown> {
  return {
    version: 1,
    canvas: { width: input.spec.width, height: input.spec.height, fps: 30 },
    materials: videoMaterials(input),
    segments: videoSegments(input),
    tracks: videoTracks(input),
  }
}

function socialJson(spec: PopostSpec): Record<string, unknown> {
  return {
    version: 1,
    brief: spec.script,
    width: spec.width,
    height: spec.height,
    pages: spec.scenes.map((scene, index) => ({
      id: `p${index + 1}`,
      name: scene.heading || `第 ${index + 1} 页`,
      htmlPath: `pages/p${index + 1}.html`,
      width: spec.width,
      height: spec.height,
    })),
  }
}

async function projectEntries(input: PackageInput): Promise<CanvasArchiveZipEntry[]> {
  const entries: CanvasArchiveZipEntry[] = []
  for (const capture of input.captures) {
    entries.push({
      name: `project/${capture.htmlRelative}`,
      data: await readFile(join(input.projectRoot, capture.htmlRelative)),
    })
  }
  for (let index = 0; index < input.voices.length; index += 1) {
    const voice = input.voices[index]!
    if (voice.audio === null || voice.wavPath === null) continue
    entries.push({
      name: `project/${String(voice.audio.file)}`,
      data: await readFile(voice.wavPath),
    })
  }
  const bed = input.voices[0]?.dub?.bed
  if (bed) entries.push({ name: 'project/assets/soundtrack.wav', data: await readFile(bed) })
  for (const visual of input.visuals) {
    if (visual === null) continue
    entries.push({
      name: `project/assets/${visual.fileName}`,
      data: await readFile(visual.assetPath),
    })
  }
  return entries
}

async function rootEntries(input: PackageInput): Promise<CanvasArchiveZipEntry[]> {
  const entries: CanvasArchiveZipEntry[] = [
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(input.manifest), 'utf8') },
  ]
  for (const page of input.pages) {
    entries.push({ name: page.fileName, data: page.bytes })
  }
  if (input.movieBytes !== null) {
    entries.push({ name: 'movie.mp4', data: input.movieBytes })
  }
  return entries
}

function projectJsonEntries(input: PackageInput): CanvasArchiveZipEntry[] {
  const json = (name: string, value: unknown): CanvasArchiveZipEntry => ({
    name: `project/${name}`,
    data: Buffer.from(JSON.stringify(value), 'utf8'),
  })
  const entries = [json('canvas.json', canvasJson(input))]
  if (input.spec.format === 'video') {
    entries.push(json('video.json', videoJson(input)))
  } else {
    entries.push(json('social-studio-project.json', socialJson(input.spec)))
  }
  return entries
}

function zipBytes(entries: CanvasArchiveZipEntry[]): Buffer {
  try {
    return buildCanvasArchiveZip(entries)
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    throw new PopostError('POPOST_RENDER_FAILED', `场景打包失败：${detail}`)
  }
}

export async function buildRenderZip(input: PackageInput): Promise<Buffer> {
  const entries = [
    ...(await rootEntries(input)),
    ...projectJsonEntries(input),
    ...(await projectEntries(input)),
  ]
  return zipBytes(entries)
}
