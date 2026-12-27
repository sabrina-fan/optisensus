import assert from 'node:assert/strict'
import test from 'node:test'
import type { RemakeShot } from '../src/remake-plan/types.ts'

export function makeShot(index: number, overrides: Partial<RemakeShot> = {}): RemakeShot {
  const startFrame = index * 30
  const endFrame = startFrame + 30
  return {
    index,
    startFrame,
    endFrame,
    frames: 30,
    transition: index === 0 ? 'cut' : 'dissolve',
    transitionFrames: index === 0 ? 0 : 8,
    direction: 'left',
    camera: 'fixed',
    amount: 100,
    cameraKeys: [
      [0, 0, 0, 1, 0],
      [29, 0, 0, 1, 0],
    ],
    objectKeys: [
      [0, 0, 0, 1, 0],
      [29, 0, 0, 1, 0],
    ],
    mediaKeys: null,
    activity: Array.from({ length: 30 }, () => 0.1),
    flashes: [],
    color: '#102030',
    palette: ['#102030', '#f0f0f0'],
    confidence: 0.92,
    ocrText: [],
    ocrBlocked: null,
    source: {
      kind: 'reference',
      referenceId: 'rr_1',
      assetId: 'asset_ref',
      sourceVersionId: 'av_ref_v1',
      sourceObjectVersion: 'av_ref_v1',
      sha256: '1'.repeat(64),
      startFrame,
      endFrame,
    },
    replacement: null,
    heading: `镜头 ${index + 1}`,
    body: '',
    hideText: false,
    review: {
      status: 'pending',
      note: null,
      confirmedVersion: null,
      confirmedShotDigest: null,
      reviewedByUserId: null,
      reviewedAt: null,
    },
    ...overrides,
  }
}

async function recoveryFixture() {
  const { RemakePlanAnalysisService } = (await import(
    new URL('../dist/remake-plan/analysis.service.js', import.meta.url).href
  )) as {
    RemakePlanAnalysisService: new (platform: object) => {
      analyzeReference(input: unknown): Promise<{ analysis: { depthApplied: boolean } }>
    }
  }
  let submitted = 0
  const service = new RemakePlanAnalysisService({
    submitSpeechAnalysis() {
      submitted++
      return { analysisId: 'unexpected', status: 'pending' }
    },
  })
  const result = (
    requireDepth: boolean,
    applied: boolean | undefined,
    jobId = 'depth_1',
    keyCount = 0,
    shot: Partial<RemakeShot> = {},
  ) =>
    service.analyzeReference({
      requireDepth,
      depthJobId: 'depth_1',
      speechProfileKey: 'voice',
      reference: { sourceVersionId: 'v-1', sha256: 'a'.repeat(64), byteSize: 1234 },
      work: {
        save: () => Promise.resolve(),
        state: {
          prepared: {
            analyzed: {
              width: 320,
              height: 240,
              frames: 30,
              hasAudio: requireDepth,
              silent: [],
              waveform: [],
            },
            shots: [
              makeShot(0, {
                camera: keyCount ? 'follow' : 'fixed',
                amount: 100,
                mediaKeys: keyCount ? Array.from({ length: keyCount }, (_, i) => [i, 0, 0, 1, 0]) : null,
                ...shot,
              }),
            ],
            depth: { jobId, trackedFrames: keyCount, cameraCompensated: true, applied },
            ocrEnabled: false,
            notes: [],
          },
        },
      },
    })
  return { result, submissions: () => submitted }
}

test('IC-015 显式深度分析恢复时不可用旧快照伪造已应用或继续送语音任务', async () => {
  const { result, submissions } = await recoveryFixture()
  for (const applied of [true, false]) {
    await assert.rejects(result(true, applied), { code: 'REMAKE_DEPTH_NO_TRACK' })
  }
  await assert.rejects(result(true, false, 'depth_1', 7), { code: 'REMAKE_DEPTH_NO_TRACK' })
  for (const shot of [
    { camera: 'fixed' as const },
    { camera: 'push' as const },
    { camera: 'follow' as const, amount: 0 },
    { mediaKeys: Array.from({ length: 7 }, () => [0, 0, 0, 1, 0] as const) },
  ]) {
    await assert.rejects(result(true, true, 'depth_1', 7, shot), { code: 'REMAKE_DEPTH_NO_TRACK' })
  }
  assert.equal(submissions(), 0)
  await assert.rejects(result(true, true, 'depth_other', 7), { code: 'REMAKE_DEPTH_MISMATCH' })
  await assert.rejects(result(true, true, 'depth_1', 2), { code: 'REMAKE_DEPTH_NO_TRACK' })
  assert.equal(submissions(), 0)
  await assert.rejects(result(true, undefined, 'depth_1', 7), { code: 'REMAKE_DEPTH_NO_TRACK' })
  assert.equal(submissions(), 0)
  assert.equal((await result(false, false)).analysis.depthApplied, false)
  assert.equal((await result(true, true, 'depth_1', 7)).analysis.depthApplied, true)
  assert.equal(submissions(), 1)
})
