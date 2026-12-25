import type { ManuscriptUpload } from './manuscript-http-flow.mts'

export const SCRIPT_TEXT = '今天去公园，看到一只猫。'
export const TIMELINE = { fps: 30, frameCount: 150 }
export const BASE_CUES = [
  { id: 'cue_1', fromFrame: 0, toFrame: 45, text: '今天去公圆' },
  { id: 'cue_2', fromFrame: 45, toFrame: 90, text: '看到一只猫' },
]

export type PayloadOverrides = {
  text?: string
  cues?: { id?: string; fromFrame: number; toFrame: number; text: string }[]
  finalCues?: { id: string; text: string }[]
  insertions?: InsertionPayload[]
  timeline?: { fps: number; frameCount: number }
  manuscript?: Record<string, unknown>
}

export type InsertionPayload = {
  id?: string
  assetId: string
  versionId: string
  atSeconds: number
  durationSeconds?: number
  label?: string
}

export function payloadOf(overrides: PayloadOverrides = {}): Record<string, unknown> {
  const text = overrides.text ?? SCRIPT_TEXT
  return {
    manuscript: {
      format: 'txt',
      fileName: '合成文案.txt',
      byteSize: Buffer.byteLength(text, 'utf8'),
      parsedBy: 'browser',
      text,
      ...overrides.manuscript,
    },
    timeline: overrides.timeline ?? TIMELINE,
    recognizedCues: overrides.cues ?? BASE_CUES,
    finalCues: overrides.finalCues ?? [],
    insertions: overrides.insertions ?? [],
  }
}

export function insertionOf(
  image: ManuscriptUpload,
  atSeconds: number,
  extra: { durationSeconds?: number; label?: string } = {},
): InsertionPayload {
  return {
    assetId: image.asset.id,
    versionId: image.version.versionId,
    atSeconds,
    ...extra,
  }
}

export function segmentsOf(
  plan: readonly { kind: string; fromFrame: number; toFrame: number }[],
): [string, number, number][] {
  return plan.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame])
}
