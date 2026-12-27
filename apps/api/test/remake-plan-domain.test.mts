import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyDepthToShots,
  auditSpeechAnalysis,
  changeoverForShot,
  parseCreatePlanBody,
  parsePatchPlanBody,
  parseReviewShotBody,
  shotDigestOf,
  applyShotReview,
  updatePlanShots,
} from '../src/remake-plan/index.ts'
import type { RemakeShot, RemakeSpeechAnalysisSnapshot } from '../src/remake-plan/types.ts'
import type { DepthTrajectory } from '../src/depth/types.ts'

function baseAnalysis(overrides: Partial<RemakeSpeechAnalysisSnapshot> = {}): RemakeSpeechAnalysisSnapshot {
  return {
    analysisId: 'spa_1',
    status: 'succeeded',
    durationMs: 3000,
    silence: { noiseDb: -45, minDurationMs: 620, intervals: [{ beginMs: 1000, endMs: 1800 }], totalMs: 800 },
    voice: {
      source: 'model',
      intervals: [
        { beginMs: 0, endMs: 900 },
        { beginMs: 1850, endMs: 2800 },
      ],
      totalMs: 1850,
    },
    localVoice: {
      frameMs: 20,
      energyDb: -40,
      minVoiceMs: 160,
      minSilenceMs: 250,
      padMs: 60,
      intervals: [
        { beginMs: 0, endMs: 900 },
        { beginMs: 1850, endMs: 2800 },
      ],
      totalMs: 1850,
    },
    voiceComparison: { overlapMs: 1850, cloudVoiceMs: 1850, localVoiceMs: 1850, consistent: true },
    speechRate: {
      value: 4.5,
      spokenCharacters: 18,
      effectiveMs: 2200,
      excludedPauseMs: 800,
      wordCount: 6,
      timedWordCount: 6,
    },
    review: { required: false, reasons: [] },
    ...overrides,
  }
}

function makeShot(index: number, overrides: Partial<RemakeShot> = {}): RemakeShot {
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

test('MP-006-V 人声区间审计：识别正常人声与短人声漏检', () => {
  const normal = auditSpeechAnalysis(baseAnalysis())
  assert.equal(normal.shortVoiceMissed, false)
  assert.equal(normal.musicFalsePositive, false)
  assert.equal(normal.noValidVoice, false)
  assert.equal(normal.reviewRequired, false)
  assert.equal(normal.speechRate, 4.5)

  const shortMissed = auditSpeechAnalysis(
    baseAnalysis({
      voice: { source: 'model', intervals: [{ beginMs: 340, endMs: 540 }], totalMs: 200 },
      localVoice: {
        frameMs: 20,
        energyDb: -40,
        minVoiceMs: 250,
        minSilenceMs: 250,
        padMs: 0,
        intervals: [],
        totalMs: 0,
      },
      voiceComparison: { overlapMs: 0, cloudVoiceMs: 200, localVoiceMs: 0, consistent: false },
      speechRate: {
        value: null,
        spokenCharacters: 2,
        effectiveMs: null,
        excludedPauseMs: 0,
        wordCount: 1,
        timedWordCount: 1,
      },
      review: { required: true, reasons: ['voice_evidence_mismatch', 'insufficient_spoken_characters'] },
    }),
  )
  assert.equal(shortMissed.shortVoiceMissed, true)
  assert.equal(shortMissed.musicFalsePositive, false)
  assert.equal(shortMissed.reviewRequired, true)
  assert.equal(shortMissed.speechRate, null)
  assert.deepEqual(shortMissed.shortVoiceIntervals, [{ beginMs: 340, endMs: 540 }])
})

test('MP-006-V 人声区间审计：识别音乐误报与无字背景音', () => {
  const musicFalsePositive = auditSpeechAnalysis(
    baseAnalysis({
      voice: { source: 'model', intervals: [], totalMs: 0 },
      localVoice: {
        frameMs: 20,
        energyDb: -40,
        minVoiceMs: 160,
        minSilenceMs: 250,
        padMs: 60,
        intervals: [{ beginMs: 0, endMs: 2000 }],
        totalMs: 2000,
      },
      voiceComparison: { overlapMs: 0, cloudVoiceMs: 0, localVoiceMs: 2000, consistent: false },
      speechRate: {
        value: null,
        spokenCharacters: 0,
        effectiveMs: null,
        excludedPauseMs: 0,
        wordCount: 0,
        timedWordCount: 0,
      },
      review: { required: true, reasons: ['voice_evidence_mismatch', 'insufficient_spoken_characters'] },
    }),
  )
  assert.equal(musicFalsePositive.musicFalsePositive, true)
  assert.equal(musicFalsePositive.reviewRequired, true)
  assert.equal(musicFalsePositive.speechRate, null)
  assert.deepEqual(musicFalsePositive.musicRiskIntervals, [{ beginMs: 0, endMs: 2000 }])

  const bgmConsistentNoWords = auditSpeechAnalysis(
    baseAnalysis({
      voice: { source: 'model', intervals: [{ beginMs: 0, endMs: 2000 }], totalMs: 2000 },
      localVoice: {
        frameMs: 20,
        energyDb: -40,
        minVoiceMs: 160,
        minSilenceMs: 250,
        padMs: 60,
        intervals: [{ beginMs: 0, endMs: 2000 }],
        totalMs: 2000,
      },
      voiceComparison: { overlapMs: 2000, cloudVoiceMs: 2000, localVoiceMs: 2000, consistent: true },
      speechRate: {
        value: null,
        spokenCharacters: 0,
        effectiveMs: null,
        excludedPauseMs: 0,
        wordCount: 0,
        timedWordCount: 0,
      },
      review: { required: true, reasons: ['insufficient_spoken_characters'] },
    }),
  )
  assert.equal(bgmConsistentNoWords.musicFalsePositive, true)
  assert.equal(bgmConsistentNoWords.reviewRequired, true)
})

test('MP-006-V 人声区间审计：纯静音不输出虚假语速', () => {
  const silence = auditSpeechAnalysis(
    baseAnalysis({
      voice: { source: 'model', intervals: [], totalMs: 0 },
      localVoice: {
        frameMs: 20,
        energyDb: -40,
        minVoiceMs: 160,
        minSilenceMs: 250,
        padMs: 60,
        intervals: [],
        totalMs: 0,
      },
      voiceComparison: { overlapMs: 0, cloudVoiceMs: 0, localVoiceMs: 0, consistent: true },
      speechRate: {
        value: null,
        spokenCharacters: 0,
        effectiveMs: null,
        excludedPauseMs: 0,
        wordCount: 0,
        timedWordCount: 0,
      },
      review: { required: true, reasons: ['no_valid_voice'] },
    }),
  )
  assert.equal(silence.noValidVoice, true)
  assert.equal(silence.speechRate, null)
  assert.equal(silence.reviewRequired, true)
})

test('替换单个镜头保留未替换镜头原版本引用，且仅清除被修改镜头的旧复核', () => {
  const initial = [makeShot(0), makeShot(1), makeShot(2)]
  const reviewed0 = applyShotReview(
    initial[0]!,
    { status: 'approved', note: 'OK' },
    1,
    'user_1',
    '2026-12-25T00:00:00.000Z',
  )
  const reviewed1 = applyShotReview(
    initial[1]!,
    { status: 'approved', note: 'OK' },
    1,
    'user_1',
    '2026-12-25T00:00:00.000Z',
  )
  const reviewed2 = applyShotReview(
    initial[2]!,
    { status: 'approved', note: 'OK' },
    1,
    'user_1',
    '2026-12-25T00:00:00.000Z',
  )
  const v1 = [reviewed0, reviewed1, reviewed2]
  const v2 = updatePlanShots(v1, [
    {
      index: 1,
      replacement: {
        assetId: 'asset_rep',
        versionId: 'av_rep_v1',
        objectVersion: 'av_rep_v1',
        sha256: '2'.repeat(64),
        contentType: 'image/png',
        fileName: 'replace.png',
        kind: 'image',
      },
      camera: 'push',
      amount: 80,
      transition: 'wipe',
      transitionFrames: 6,
      direction: 'right',
    },
  ])
  assert.equal(v2[0]!.replacement, null)
  assert.equal(v2[2]!.replacement, null)
  assert.equal(v2[0]!.source.sourceVersionId, 'av_ref_v1')
  assert.equal(v2[2]!.source.sourceVersionId, 'av_ref_v1')
  assert.equal(v2[1]!.replacement?.versionId, 'av_rep_v1')
  assert.equal(v2[0]!.review.status, 'approved')
  assert.equal(v2[0]!.review.confirmedShotDigest, shotDigestOf(v2[0]!))
  assert.equal(v2[2]!.review.status, 'approved')
  assert.equal(v2[1]!.review.status, 'pending')
  assert.equal(v2[1]!.review.confirmedShotDigest, null)
})

test('转场帧数按相邻较短镜头钳制，深度轨迹按帧匹配且不覆盖手动运镜', () => {
  const shortShots = [
    makeShot(0, { frames: 30 }),
    makeShot(1, { frames: 10, startFrame: 30, endFrame: 40, transition: 'slide', transitionFrames: 25 }),
  ]
  assert.equal(changeoverForShot(shortShots, 0), undefined)
  const clamped = changeoverForShot(shortShots, 1)
  assert.deepEqual(clamped, { transition: 'slide', frames: 9, direction: 'left', mode: 'push' })

  const trajectory: DepthTrajectory = {
    algorithm: 'depth-centroid-v1',
    sourceFrameCount: 60,
    trackedFrames: 60,
    frameIntervalMs: 33,
    cameraCompensated: true,
    keys: [
      { frameIndex: 0, dx: 0, dy: 0, weight: 1, angle: 0 },
      { frameIndex: 5, dx: 0.05, dy: 0.01, weight: 1, angle: 0 },
      { frameIndex: 10, dx: 0.1, dy: 0.02, weight: 1, angle: 0 },
      { frameIndex: 15, dx: 0.12, dy: 0.03, weight: 1, angle: 0 },
      { frameIndex: 20, dx: 0.15, dy: 0.04, weight: 1, angle: 0 },
      { frameIndex: 29, dx: 0.2, dy: 0.05, weight: 1, angle: 0 },
      { frameIndex: 30, dx: 0.0, dy: 0.0, weight: 1, angle: 0 },
      { frameIndex: 45, dx: 0.1, dy: 0.0, weight: 1, angle: 0 },
      { frameIndex: 59, dx: 0.2, dy: 0.0, weight: 1, angle: 0 },
    ],
  }
  const applied = applyDepthToShots(
    [makeShot(0, { camera: 'follow', amount: 100 }), makeShot(1, { camera: 'fixed', amount: 100 })],
    60,
    trajectory,
  )
  assert.ok(applied[0]!.mediaKeys !== null && applied[0]!.mediaKeys.length === 6)
  assert.equal(applied[1]!.mediaKeys, null)
  const sparse = applyDepthToShots(
    [makeShot(0, { camera: 'follow', amount: 100 }), makeShot(1, { camera: 'follow', amount: 100 })],
    60,
    trajectory,
  )
  assert.equal(sparse[1]!.mediaKeys, null)
  const manual = [makeShot(0, { camera: 'fixed' }), makeShot(1, { camera: 'follow', amount: 0 })]
  assert.throws(() => applyDepthToShots(manual, 60, trajectory, true), { code: 'REMAKE_DEPTH_NO_TRACK' })
  assert.ok(applyDepthToShots(manual, 60, trajectory).every((shot) => shot.mediaKeys === null))
  const both = [makeShot(0, { camera: 'follow' }), makeShot(1, { camera: 'follow' })]
  assert.throws(() => applyDepthToShots(both, 60, { ...trajectory, keys: [] }, true), {
    code: 'REMAKE_DEPTH_NO_TRACK',
  })
  const repeated = {
    ...trajectory,
    keys: [...Array.from({ length: 6 }, () => trajectory.keys[0]!), ...trajectory.keys.slice(6)],
  }
  assert.throws(() => applyDepthToShots(both, 60, repeated, true), { code: 'REMAKE_DEPTH_NO_TRACK' })
  assert.ok(applyDepthToShots(both, 60, repeated).every((shot) => shot.mediaKeys === null))
  assert.deepEqual(applyDepthToShots(both, 60, trajectory, true), sparse)
})

test('严格输入校验拒绝宿主路径、身份篡改、非法转场与越界参数', () => {
  assert.throws(() =>
    parseCreatePlanBody({ requestKey: 'k1', referenceId: 'rr_1', name: 'x', localPath: '/etc/passwd' }),
  )
  assert.throws(() =>
    parseCreatePlanBody({ requestKey: 'k1', referenceId: 'rr_1', name: 'x', ownerNamespace: 'ns_bad' }),
  )
  assert.throws(() => parsePatchPlanBody({ expectedVersion: 1, shots: [{ index: 0, transitionFrames: 99 }] }))
  assert.throws(() => parseReviewShotBody({ status: 'invalid' }))
  const ok = parseCreatePlanBody({
    requestKey: 'plan-1',
    referenceId: 'rr_1',
    name: '合成复刻',
    cuts: [30, 60],
  })
  assert.deepEqual(ok.cuts, [30, 60])
})

test('IC-015 显式深度分析恢复时不可用旧快照伪造已应用或继续送语音任务', async () => {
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
  assert.equal(submitted, 0)
  await assert.rejects(result(true, true, 'depth_other', 7), { code: 'REMAKE_DEPTH_MISMATCH' })
  await assert.rejects(result(true, true, 'depth_1', 2), { code: 'REMAKE_DEPTH_NO_TRACK' })
  assert.equal(submitted, 0)
  await assert.rejects(result(true, undefined, 'depth_1', 7), { code: 'REMAKE_DEPTH_NO_TRACK' })
  assert.equal(submitted, 0)
  assert.equal((await result(false, false)).analysis.depthApplied, false)
  assert.equal((await result(true, true, 'depth_1', 7)).analysis.depthApplied, true)
  assert.equal(submitted, 1)
})
