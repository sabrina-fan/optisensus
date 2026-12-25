import { createHash } from 'node:crypto'
import type { EditorSnapshot } from '../../src/editor/types.ts'
import { buildSoundSnapshot } from '../../src/sound/plan.ts'

export type ExternalInput = {
  actionId: string
  assetId: string
  versionId: string
  fileName: string
  contentType: string
  sha256: string
  byteSize: number
  source: string
  license: string
  author: string
}

export const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

export function editorSnapshot(overrides: Partial<EditorSnapshot> = {}): EditorSnapshot {
  const ref = {
    assetId: 'asset-source',
    versionId: 'version-source',
    name: '合成口播',
    kind: 'video' as const,
    contentType: 'video/mp4',
    fileName: 'source.mp4',
    sha256: sha('source-video'),
    byteSize: 2048,
  }
  return {
    formatVersion: 1,
    source: {
      nodeId: 'video-main',
      asset: ref,
      width: 404,
      height: 720,
      fps: 30,
      frameCount: 60,
      ...overrides.source,
    },
    audio: {
      trackId: 'audio-original',
      source: 'original',
      assetId: ref.assetId,
      versionId: ref.versionId,
      fileName: ref.fileName,
      preserved: true,
    },
    replacements: [],
    subtitles: [],
  }
}

export function timelineOf(snapshot: EditorSnapshot) {
  const { asset, fps, frameCount } = snapshot.source
  return {
    assetId: asset.assetId,
    versionId: asset.versionId,
    name: asset.name,
    fileName: asset.fileName,
    sha256: asset.sha256,
    byteSize: asset.byteSize,
    width: snapshot.source.width,
    height: snapshot.source.height,
    fps,
    frameCount,
    durationSeconds: frameCount / fps,
  }
}

export function externalOf(overrides: Partial<ExternalInput> = {}): ExternalInput {
  return {
    actionId: 'act-0-1',
    assetId: 'asset-sfx',
    versionId: 'version-sfx',
    fileName: 'external.wav',
    contentType: 'audio/wav',
    sha256: sha('external-sfx'),
    byteSize: 1024,
    source: '合成外部音效库',
    license: 'CC-BY-4.0',
    author: '测试作者',
    ...overrides,
  }
}

export function planOf(settings: {
  profile: 'natural' | 'soft' | 'off'
  mutedShots?: number[]
  externalSounds?: ExternalInput[]
}) {
  return buildSoundSnapshot({
    editorRevision: 2,
    timeline: timelineOf(editorSnapshot()),
    profile: settings.profile,
    mutedShots: settings.mutedShots ?? [],
    externalSounds: settings.externalSounds ?? [],
  }).snapshot
}

export function voiceTrack(seconds = 2, frequency = 220, amplitude = 0.3): Float32Array {
  const rate = 48000
  const samples = Math.round(seconds * rate)
  const output = new Float32Array(samples * 2)
  for (let i = 0; i < samples; i++) {
    const t = i / rate
    const value =
      amplitude * Math.sin(2 * Math.PI * frequency * t) + 0.08 * Math.sin(2 * Math.PI * frequency * 2 * t)
    output[i * 2] = value
    output[i * 2 + 1] = value
  }
  return output
}

export function externalTrack(seconds = 0.18): Float32Array {
  const rate = 48000
  const samples = Math.round(seconds * rate)
  const output = new Float32Array(samples * 2)
  for (let i = 0; i < samples; i++) {
    const t = i / rate
    const envelope = Math.exp(-t * 20)
    const value = 0.6 * envelope * Math.sin(2 * Math.PI * 880 * t)
    output[i * 2] = value
    output[i * 2 + 1] = value
  }
  return output
}
