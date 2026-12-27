import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDepthSubmitBody } from '../src/depth-request.ts'

const calibration = [
  { frame: 0, near: [40, 60], far: [5, 5] },
  { frame: 29, near: [98, 60], far: [5, 5] },
]

for (const target of [
  { trigger: 'remake', referenceId: 'ref' },
  { trigger: 'canvas', sourceNodeId: 'node', canvasId: 'canvas', expectedVersion: 1 },
]) {
  test(target.trigger + ' rejects uncalibrated video depth and provider overrides before billing', () => {
    const body = {
      ...target,
      assetId: 'asset',
      versionId: 'version',
      idempotencyKey: 'once',
      profileKey: 'depth-mk',
      frameCount: 90,
      frameIntervalMs: 100,
    }
    for (const parameters of [
      { videoDepth: {} },
      { videoDepth: { calibration, cuts: [30, 30] } },
      { videoDepth: { calibration, url: 'https://invalid.test' } },
      { videoDepth: { calibration }, model: 'override' },
    ]) {
      assert.throws(() => parseDepthSubmitBody({ ...body, parameters }), { code: 'INVALID_DEPTH_REQUEST' })
    }
    const parameters = { videoDepth: { calibration, cuts: [30, 60] } }
    assert.deepEqual(parseDepthSubmitBody({ ...body, parameters }).request.parameters, parameters)
    const expectedModel = { modelId: 'video-depth', configVersion: 2 }
    const selected = parseDepthSubmitBody({ ...body, parameters, expectedModel })
    assert.deepEqual(selected.request.expectedModel, expectedModel)
    assert.notEqual(selected.requestHash, parseDepthSubmitBody({ ...body, parameters }).requestHash)
    for (const invalid of [
      {},
      null,
      { ...expectedModel, configVersion: 0 },
      { ...expectedModel, url: 'x' },
    ]) {
      assert.throws(() => parseDepthSubmitBody({ ...body, parameters, expectedModel: invalid }), {
        code: 'INVALID_DEPTH_REQUEST',
      })
    }
    assert.throws(() => parseDepthSubmitBody({ ...body, expectedModel }), { code: 'INVALID_DEPTH_REQUEST' })
  })
}

test('VFR mapping keeps original PTS and picks the displayed frame at each rational tick', async () => {
  const { workTimeline } = await import('../src/depth-timeline.ts')
  const source = { width: 480, height: 270, timeBase: '1/1000', pts: [100, 145, 200], duration: 134 }
  assert.deepEqual(workTimeline(source).sourcePts, [100, 100, 145, 200, 200])
  assert.throws(() => workTimeline({ ...source, pts: [100, 145, 145] }), { code: 'DEPTH_FRAME_TIME_INVALID' })
  assert.throws(() => workTimeline({ ...source, duration: 600001 }), { code: 'DEPTH_FRAME_TIME_INVALID' })
  assert.throws(() => workTimeline({ ...source, width: 4096 }), { code: 'DEPTH_FRAME_DIMENSIONS_INVALID' })
})

const frameRequest = {
  trigger: 'canvas',
  sourceNodeId: 'node',
  canvasId: 'canvas',
  expectedVersion: 1,
  profileKey: 'depth-mk',
  assetId: 'asset',
  versionId: 'version',
  idempotencyKey: 'once',
  frameIntervalMs: 100,
}

test('every 30 fps work frame from 1 through 5400 is accepted before work preparation', async () => {
  const { businessTimeline } = await import('../src/depth-timeline.ts')
  for (let frameCount = 1; frameCount <= 5400; frameCount += 1) {
    const calibration =
      frameCount === 1
        ? [{ frame: 0, near: [40, 60], far: [5, 5] }]
        : [
            { frame: 0, near: [40, 60], far: [5, 5] },
            { frame: Math.min(29, frameCount - 1), near: [98, 60], far: [5, 5] },
          ]
    assert.equal(
      parseDepthSubmitBody({
        ...frameRequest,
        frameCount,
        parameters: { videoDepth: { calibration } },
      }).request.frameCount,
      frameCount,
    )
    const timeline = businessTimeline({
      width: 480,
      height: 270,
      timeBase: '1/30',
      pts: frameCount === 1 ? [0] : [0, frameCount - 1],
      duration: frameCount,
    })
    assert.equal(timeline.frameCount, frameCount)
  }
})

test('zero and over-limit frame counts are rejected by both request and timeline', async () => {
  const { businessTimeline } = await import('../src/depth-timeline.ts')
  assert.throws(() =>
    parseDepthSubmitBody({
      ...frameRequest,
      frameCount: 0,
      parameters: { videoDepth: { calibration: [{ frame: 0, near: [40, 60], far: [5, 5] }] } },
    }),
  )
  assert.throws(() =>
    parseDepthSubmitBody({
      ...frameRequest,
      frameCount: 5401,
      parameters: { videoDepth: { calibration } },
    }),
  )
  assert.throws(
    () =>
      businessTimeline({
        width: 480,
        height: 270,
        timeBase: '1/30',
        pts: [0],
        duration: 0,
      }),
    { code: 'DEPTH_FRAME_TIME_INVALID' },
  )
  assert.throws(
    () =>
      businessTimeline({
        width: 480,
        height: 270,
        timeBase: '1/30',
        pts: [0, 5399],
        duration: 5401,
      }),
    { code: 'DEPTH_FRAME_TIME_INVALID' },
  )
})

test('video-depth only accepts the bound HEVC artifact, preserving original sample separately', async () => {
  const { videoInput, videoArtifact } = await import('../src/depth-media-contract.ts')
  const sample = { assetVersionId: 'work', digest: 'a'.repeat(64), mediaType: 'video/mp4' }
  const work = {
    sample,
    expectedModel: { modelId: 'mk', configVersion: 2 },
    timeline: {
      width: 480,
      height: 270,
      frameCount: 90,
      durationMs: 3000,
      sourceTimeBase: '1/30',
      sourcePts: Array.from({ length: 90 }, (_, i) => i),
      fpsNumerator: 30 as const,
      fpsDenominator: 1 as const,
    },
  }
  assert.deepEqual(videoInput(work), {
    kind: 'video-depth',
    sample,
    width: 480,
    height: 270,
    frameCount: 90,
    durationMs: 3000,
    fpsNumerator: 30,
    fpsDenominator: 1,
  })
  const artifact = {
    platformVersionId: 'result',
    digest: 'b'.repeat(64),
    mediaType: 'video/mp4',
    byteSize: 100,
  }
  const output = {
    kind: 'video-depth',
    sample,
    durationMs: 3000,
    artifact,
    codec: 'hevc',
    representation: 'relative-grayscale',
  }
  assert.deepEqual(videoArtifact(work, output), artifact)
  for (const bad of [
    { text: 'description' },
    { ...output, sample: { ...sample, assetVersionId: 'wrong' } },
    { ...output, durationMs: 2999 },
    { ...output, artifact: { ...artifact, url: 'https://invalid.test' } },
    { ...output, artifact: { ...artifact, byteSize: 2 ** 31 } },
  ]) {
    assert.throws(() => videoArtifact(work, bad), { code: 'DEPTH_OUTPUT_INVALID' })
  }
})

test('provider boundary accepts 10 min at 2K, rejects longer or larger clips and preserves seam ticks', async () => {
  const { workTimeline, verifyTimeline } = await import('../src/depth-timeline.ts')
  const pts = Array.from({ length: 18000 }, (_, i) => i)
  const source = { width: 2560, height: 1440, duration: 18000, timeBase: '1/30', pts }
  const timeline = workTimeline(source)
  assert.equal(timeline.durationMs, 600000)
  assert.equal(timeline.sourcePts[1000], 1000)
  assert.throws(() => workTimeline({ ...source, width: 2562 }), { code: 'DEPTH_FRAME_DIMENSIONS_INVALID' })
  assert.throws(() => workTimeline({ ...source, duration: 18001 }), { code: 'DEPTH_FRAME_TIME_INVALID' })
  assert.throws(() => verifyTimeline({ ...source, pts: pts.with(1000, 999) }, timeline), {
    code: 'DEPTH_FRAME_TIME_INVALID',
  })
})

for (const target of [
  { trigger: 'canvas', canvasId: 'c', expectedVersion: 1, sourceNodeId: 'node' },
  { trigger: 'remake', referenceId: 'ref' },
]) {
  test(target.trigger + ' validates business frame limits independently from source duration', async () => {
    const body = {
      ...target,
      profileKey: 'depth-mk',
      assetId: 'asset',
      versionId: 'version',
      idempotencyKey: 'once',
      parameters: { videoDepth: { calibration } },
      frameIntervalMs: 100,
    }
    for (const frameCount of [0, 5401, 18000]) {
      assert.throws(() => parseDepthSubmitBody({ ...body, frameCount }), { code: 'INVALID_DEPTH_REQUEST' })
    }
    for (const frameCount of [1, 5399, 5400]) {
      const marks = frameCount === 1 ? calibration.slice(0, 1) : calibration
      assert.equal(
        parseDepthSubmitBody({
          ...body,
          frameCount,
          parameters: { videoDepth: { calibration: marks } },
        }).request.frameCount,
        frameCount,
      )
    }
    const { businessTimeline } = await import('../src/depth-timeline.ts')
    const source = { width: 3840, height: 2160, timeBase: '1/1000', pts: [0, 100], duration: 300 }
    for (const duration of [0, 180011, 600000]) {
      assert.throws(() => businessTimeline({ ...source, duration }), { code: 'DEPTH_FRAME_TIME_INVALID' })
    }
    const work = businessTimeline(source)
    assert.deepEqual([work.width, work.height, work.frameCount], [1440, 810, 9])
    assert.equal(businessTimeline({ ...source, duration: 299 }).frameCount, 9)
    assert.equal(businessTimeline({ ...source, duration: 180000 }).frameCount, 5400)
  })
}
