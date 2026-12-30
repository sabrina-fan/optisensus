import assert from 'node:assert/strict'
import { EditorError } from '../../src/editor/errors.ts'
import { cutPointsFromEvidence } from '../../src/editor/pause-cuts.ts'
import { buildInitialSnapshot } from '../../src/editor/timeline.ts'
import type {
  EditorAssetRef,
  EditorPauseTrimAnalysisRecord,
  EditorPauseTrimEvidence,
} from '../../src/editor/types.ts'

function sourceAsset(): EditorAssetRef {
  return {
    assetId: 'ast_source',
    versionId: 'av_source_1',
    name: '合成口播视频',
    kind: 'video',
    contentType: 'video/mp4',
    fileName: 'source.mp4',
    sha256: 'a'.repeat(64),
    byteSize: 48,
  }
}

function imageAsset(): EditorAssetRef {
  return {
    assetId: 'ast_grid',
    versionId: 'av_grid_1',
    name: '替换图',
    kind: 'image',
    contentType: 'image/png',
    fileName: 'grid.png',
    sha256: 'b'.repeat(64),
    byteSize: 96,
  }
}

export function gridAssets(): Map<string, EditorAssetRef> {
  return new Map([['ast_grid\u0000av_grid_1', imageAsset()]])
}

export function initialSnapshot() {
  return buildInitialSnapshot(
    {
      width: 360,
      height: 640,
      fps: 30,
      frameCount: 180,
      subtitles: [
        { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场口播' },
        { id: 'sub_outro', fromFrame: 130, toFrame: 160, text: '后段口播' },
      ],
    },
    sourceAsset(),
  )
}

export function speechEvidence(
  overrides: Partial<Exclude<EditorPauseTrimEvidence, { engine: 'ffmpeg' }>> = {},
): EditorPauseTrimEvidence {
  const base: EditorPauseTrimEvidence = {
    schemaVersion: '1.0',
    timeBase: 'milliseconds',
    audio: {
      original: { formatName: 'wav', sampleRate: 44100, channels: 2, durationMs: 6000 },
      normalized: { sampleRate: 16000, channels: 1, durationMs: 6000 },
    },
    silence: {
      noiseDb: -45,
      minDurationMs: 620,
      intervals: [{ beginMs: 1500, endMs: 4000 }],
      totalMs: 2500,
    },
    voice: {
      source: 'model',
      intervals: [
        { beginMs: 0, endMs: 1560 },
        { beginMs: 3940, endMs: 5500 },
      ],
      totalMs: 3120,
    },
    localVoice: {
      intervals: [
        { beginMs: 0, endMs: 1560 },
        { beginMs: 3940, endMs: 5500 },
      ],
      totalMs: 3120,
    },
    voiceComparison: { overlapMs: 3120, cloudVoiceMs: 3120, localVoiceMs: 3120, consistent: true },
    review: { required: false, reasons: [] },
    ...overrides,
  }
  return base
}

export function reviewEvidence(): EditorPauseTrimEvidence {
  return speechEvidence({
    voice: { source: 'model', intervals: [], totalMs: 0 },
    localVoice: { intervals: [], totalMs: 0 },
    voiceComparison: { overlapMs: 0, cloudVoiceMs: 0, localVoiceMs: 0, consistent: true },
    review: { required: true, reasons: ['no_valid_voice'] },
  })
}

export function sourceFrames() {
  return { fps: 30, frameCount: 180 }
}

export function analysisRecord(
  evidence: EditorPauseTrimEvidence,
  overrides: Partial<EditorPauseTrimAnalysisRecord> = {},
): EditorPauseTrimAnalysisRecord {
  const cutPoints = cutPointsFromEvidence(evidence, sourceFrames())
  return {
    id: 'pta_domain_1',
    scope: {
      workspaceId: 'ws_domain',
      ownerNamespace: 'owner_domain',
      workbench: 'cy',
      projectId: 'prj_domain',
    },
    sourceAssetId: 'ast_source',
    sourceVersionId: 'av_source_1',
    sourceDurationMs: 6000,
    speechAnalysisId: 'spa_domain_1',
    options: { noiseDb: -45, minDurationMs: 620 },
    evidence,
    cutPoints,
    createdByUserId: 'user-1',
    createdAt: '2026-12-24T00:00:00.000Z',
    ...overrides,
  }
}

export function expectEditorError(code: string, run: () => unknown): EditorError {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof EditorError, `应抛出 EditorError，实际 ${String(error)}`)
    assert.equal(error.code, code)
    return error
  }
  assert.fail(`应抛出 ${code}`)
}
