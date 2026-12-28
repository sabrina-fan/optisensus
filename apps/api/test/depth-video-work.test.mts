import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { prepareWork, trackWork } from '../src/depth-video-work.ts'

import { applyDepthToShots } from '../src/remake-plan/controls.ts'
import { SOURCE_VERSION } from './support/depth-http-fixture-data.mts'
import { clip, scale, renderRelativeDepth, riggingClip, suspendedClip } from './depth-video-clips.mts'
import { digest, workFixture } from './depth-video-work-fixture.mts'

test(
  '30fps HEVC round trip tracks per shot, rejects wrong frame order and missing frames',
  { timeout: 90000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-test-'))
    try {
      clip(dir, false)
      const calibration = {
        cuts: [30, 60],
        calibration: [
          { frame: 0, near: [40, 60], far: [5, 5] },
          { frame: 29, near: [100, 60], far: [5, 5] },
        ],
      }
      const timeline = await prepareWork(dir, calibration)
      assert.deepEqual(timeline.sourcePts.length, 90)
      assert.equal(timeline.durationMs, 3000)
      clip(dir, true)
      const result = await trackWork(dir, timeline, calibration, [])
      assert.deepEqual(
        result.shots.map((s) => s.tracked),
        [29, 29, 0],
      )
      assert.ok(Math.abs(result.trajectory.keys.find((k) => k.frameIndex === 29)!.dx - 58 / 480) < 0.01)
      assert.ok(result.trajectory.keys.every((k) => k.frameIndex < 60))
      clip(dir, true, true)
      await assert.rejects(trackWork(dir, timeline, calibration, []), { code: 'DEPTH_FRAME_VALUES_INVALID' })
      clip(dir, true, false, 89)
      await assert.rejects(trackWork(dir, timeline, calibration, []), { code: 'DEPTH_FRAMES_MISSING' })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
)

test(
  'one-frame depth work keeps its timestamp and accepts polarity without inventing a trajectory',
  { timeout: 30000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-one-frame-'))
    try {
      clip(dir, false, false, 1)
      const calibration = {
        calibration: [{ frame: 0, near: [40, 60], far: [5, 5] }],
      }
      const timeline = await prepareWork(dir, calibration)
      assert.deepEqual([timeline.frameCount, timeline.durationMs, timeline.sourcePts], [1, 33, [0]])
      clip(dir, true, false, 1)
      const result = await trackWork(dir, timeline, calibration, [])
      assert.equal(result.inverted, false)
      assert.deepEqual(result.shots, [{ start: 0, end: 1, tracked: 0 }])
      assert.deepEqual(result.trajectory.keys, [])
      assert.equal(result.trajectory.sourceFrameCount, 1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
)

for (const scenario of ['other-project', 'revoked', 'over-limit']) {
  test('DepthService controlled work order / ' + scenario, { timeout: 60000 }, async (t) => {
    const { route, service, body, files, counts } = await workFixture(t, scenario, 'remake')
    if (scenario === 'other-project') {
      await assert.rejects(service.submit(route, body), { code: 'ASSET_FORBIDDEN' })
      assert.equal(counts.submissions, 0)
      return
    }
    if (scenario === 'revoked') {
      await assert.rejects(service.submit(route, body), { code: 'INVALID_DEPTH_REQUEST' })
      assert.equal(counts.submissions, 0)
      assert.equal(files.has('temp'), false)
      return
    }
    await assert.rejects(service.submit(route, { ...body, frameCount: 5401 }), {
      code: 'INVALID_DEPTH_REQUEST',
    })
    assert.equal(counts.submissions, 0)
    assert.equal(files.has('temp'), false)
  })
}

test(
  'single-frame claim cannot bypass multi-frame calibration before upload or billing',
  { timeout: 60000 },
  async (t) => {
    const { route, service, body, files, counts, store } = await workFixture(t, 'remake', 'remake')
    const oneFrame = {
      ...body,
      frameCount: 1,
      parameters: {
        videoDepth: {
          calibration: [body.parameters.videoDepth.calibration[0]],
        },
      },
    }
    await assert.rejects(service.submit(route, oneFrame), {
      code: 'INVALID_DEPTH_REQUEST',
    })
    assert.equal(counts.submissions, 0)
    assert.equal(files.has('temp'), false)
    assert.equal(store.findJob(), undefined)
  },
)

function assertSuccessfulWork(
  fixture: Awaited<ReturnType<typeof workFixture>>,
  trigger: 'canvas' | 'remake',
) {
  const { store, files, counts } = fixture
  const saved = store.findJob()
  assert.equal(saved.status, 'succeeded')
  assert.equal(saved.result?.source.assetVersionId, SOURCE_VERSION)
  assert.equal(saved.result?.trajectory.trackedFrames, 58)
  assert.equal(saved.result?.depthVideo.sha256, digest(files.get('result')!))
  assert.equal(counts.submissions, 1)
  assert.equal(counts.lookups, trigger === 'remake' ? 1 : 0)
}

for (const scenario of [
  'remake',
  'canvas',
  'no-foreground',
  'wrong-model',
  'wrong-digest',
  'cancel-late',
  'expired',
]) {
  const trigger = ['canvas', 'cancel-late'].includes(scenario) ? 'canvas' : 'remake'
  test('DepthService controlled work order / ' + scenario, { timeout: 60000 }, async (t) => {
    const fixture = await workFixture(t, scenario, trigger)
    const { route, service, body, files, store } = fixture
    assert.equal((await service.submit(route, body)).status, 202)
    assert.equal((await service.submit(route, body)).status, 200)
    if (scenario === 'cancel-late') await service.cancelJob(route, store.findJob().id)
    const reply = await service.reconcileJob(route, store.findJob().id)
    const saved = store.findJob()
    if (scenario === 'cancel-late' || scenario === 'expired') {
      assert.equal(saved.status, scenario === 'cancel-late' ? 'cancelled' : 'failed')
      assert.equal(
        saved.error?.code,
        scenario === 'cancel-late' ? 'DEPTH_CANCELLED' : 'DEPTH_SAMPLE_MISMATCH',
      )
      assert.equal(files.has('result'), false)
      return
    }
    assert.equal(reply.status, 200)
    if (['no-foreground', 'wrong-model', 'wrong-digest'].includes(scenario)) {
      assert.equal(saved.status, 'failed')
      assert.equal(
        saved.error?.code,
        scenario === 'no-foreground' ? 'DEPTH_TRAJECTORY_INCOMPLETE' : 'DEPTH_OUTPUT_INVALID',
      )
      assert.equal(files.has('result'), false)
      return
    }
    assertSuccessfulWork(fixture, trigger)
  })
}

test(
  'VFR source at nonuniform ticks becomes a 30 fps work clip with matching decoded content',
  { timeout: 20000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-vfr-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const bytes = Buffer.concat([20, 100, 230, 50, 60, 70, 80, 90].map((y) => Buffer.alloc(96 * 96, y)))
    execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'gray',
        '-s',
        '96x96',
        '-r',
        '30',
        '-i',
        'pipe:0',
        '-vf',
        'setpts=if(eq(N\\,0)\\,0\\,N+1)',
        '-fps_mode',
        'vfr',
        '-c:v',
        'libx264',
        '-bf',
        '0',
        '-pix_fmt',
        'yuv420p',
        'source.mp4',
      ],
      { cwd: dir, input: bytes, timeout: 8000 },
    )
    const timeline = await prepareWork(dir, {
      calibration: [
        { frame: 0, near: [1, 1], far: [2, 2] },
        { frame: 2, near: [1, 1], far: [2, 2] },
      ],
    })
    assert.deepEqual(timeline.sourcePts, [0, 0, 1024, 1536, 2048, 2560, 3072, 3584, 4096])
    const frames = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', 'work.mp4', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'],
      { cwd: dir, timeout: 8000 },
    )
    assert.equal(frames.length, 9 * 9216)
    for (const [i, value] of [20, 20, 100, 230].entries()) assert.ok(Math.abs(frames[i * 9216]! - value) < 3)
  },
)

test(
  '720p moving camera, inverted depth, occluded final shot and frame-permuted HEVC',
  { timeout: 90000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-cuts-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    clip(dir, false, false, 90, true)
    clip(dir, true)
    await scale(dir, 'source', 'null')
    await scale(dir, 'depth', 'negate')
    const config = {
      cuts: [30, 60],
      calibration: [
        { frame: 0, near: [110, 160], far: [10, 10] },
        { frame: 29, near: [265, 160], far: [10, 10] },
      ],
    }
    const timeline = await prepareWork(dir, config)
    const result = await trackWork(dir, timeline, config, [
      { frame: 0, dx: 0, dy: 0 },
      { frame: 89, dx: 89 / 480, dy: 0 },
    ])
    assert.equal(result.inverted, true)
    const shots = [0, 30, 60].map((startFrame) => ({
      startFrame,
      endFrame: startFrame + 30,
      frames: 30,
      camera: 'follow',
      amount: 100,
      cameraKeys: [
        [0, 0, 0, 1, 0],
        [29, 0, 0, 1, 0],
      ],
    }))
    const applied = applyDepthToShots(shots as never, 90, result.trajectory)
    assert.deepEqual(
      applied.map((shot) => shot.mediaKeys !== null),
      [true, true, false],
    )
    assert.deepEqual(
      result.shots.map((s) => s.tracked),
      [29, 29, 0],
    )
    assert.ok(Math.abs(result.trajectory.keys.find((k) => k.frameIndex === 29)!.dx - 29 / 480) < 0.01)
    assert.equal(result.trajectory.keys.find((k) => k.frameIndex === 30)!.dx, 0)
    clip(dir, true)
    await scale(
      dir,
      'depth',
      'shuffleframes=' + Array.from({ length: 90 }, (_, i) => (i === 5 ? 23 : i === 23 ? 5 : i)).join(' '),
    )
    await assert.rejects(trackWork(dir, timeline, config, []), { code: 'DEPTH_FRAME_VALUES_INVALID' })
  },
)

test(
  'three solid colors retain all 90 timestamps but cannot establish near/far polarity',
  { timeout: 30000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-colors-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const colors = ['red', 'green', 'blue'].flatMap((c) => [
      '-f',
      'lavfi',
      '-i',
      'color=' + c + ':s=480x270:r=30:d=1',
    ])
    execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        ...colors,
        '-filter_complex',
        '[0:v][1:v][2:v]concat=n=3:v=1:a=0',
        '-threads',
        '1',
        'source.mp4',
      ],
      { cwd: dir, timeout: 10000 },
    )
    execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        'source.mp4',
        '-vf',
        'hue=s=0',
        '-c:v',
        'libx265',
        '-x265-params',
        'pools=none:frame-threads=1:log-level=error',
        'depth.mp4',
      ],
      { cwd: dir, timeout: 10000 },
    )
    const config = {
      calibration: [
        { frame: 0, near: [32, 64], far: [10, 10] },
        { frame: 70, near: [32, 64], far: [10, 10] },
      ],
    }
    const timeline = await prepareWork(dir, config)
    assert.deepEqual(
      [timeline.frameCount, timeline.width, timeline.height, timeline.durationMs],
      [90, 480, 270, 3000],
    )
    await assert.rejects(trackWork(dir, timeline, config, []), { code: 'DEPTH_FRAME_VALUES_INVALID' })
  },
)

test(
  'relative depth follows a textured foreground despite exposure drift and soft edges',
  { timeout: 60000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-relative-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    clip(dir, false, false, 24)
    clip(dir, true, false, 24)
    await rename(join(dir, 'depth.mp4'), join(dir, 'planes.mp4'))
    const config = {
      cuts: [],
      calibration: [
        { frame: 0, near: [65, 80], far: [250, 80] },
        { frame: 23, near: [111, 80], far: [250, 80] },
      ],
    }
    const timeline = await prepareWork(dir, config)
    const order = Array.from({ length: 24 }, (_, i) => i)
    renderRelativeDepth(dir, order, 0)
    const result = await trackWork(dir, timeline, config, [])
    assert.equal(result.trajectory.trackedFrames, 23)
    assert.ok(Math.abs(result.trajectory.keys.at(-1)!.dx - 46 / 480) < 0.01)
    for (const [indices, offset] of [
      [order.with(12, 11), 0],
      [order.with(11, 12).with(12, 11), 0],
      [order.with(5, 18).with(18, 5), 0],
      [order, 24],
    ] as const) {
      renderRelativeDepth(dir, indices, offset)
      await assert.rejects(
        trackWork(dir, timeline, config, []),
        { code: 'DEPTH_FRAME_VALUES_INVALID' },
        'offset ' + offset + ' / ' + indices.join(','),
      )
    }
  },
)

test(
  'suspended subject stays aligned across varying strap widths and a sloping floor',
  { timeout: 60000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-suspended-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const order = Array.from({ length: 24 }, (_, i) => i)
    suspendedClip(dir, false, false, order)
    const config = {
      cuts: [],
      calibration: [
        { frame: 0, near: [65, 80], far: [250, 80] },
        { frame: 23, near: [111, 80], far: [250, 80] },
      ],
    }
    const timeline = await prepareWork(dir, config)
    for (const floor of [false, true]) {
      suspendedClip(dir, true, floor, order)
      const { trajectory } = await trackWork(dir, timeline, config, [])
      assert.equal(trajectory.trackedFrames, 23)
      assert.equal(trajectory.keys.at(-1)!.frameIndex, 23)
      assert.ok(trajectory.keys.every((k) => Math.abs(k.dx - (2 * k.frameIndex) / 480) < 0.01))
      assert.ok(trajectory.keys.every((k) => Math.abs(k.dy) < 0.01))
    }
    for (const frames of [order.with(12, 11), order.with(11, 12).with(12, 11)]) {
      suspendedClip(dir, true, true, frames)
      await assert.rejects(trackWork(dir, timeline, config, []), { code: 'DEPTH_FRAME_VALUES_INVALID' })
    }
  },
)

test('thin rigging can disappear without masking an adjacent depth swap', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'depth-rigging-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const order = Array.from({ length: 24 }, (_, i) => 23 - i)
  riggingClip(dir, false, order)
  const config = {
    cuts: [],
    calibration: [
      { frame: 0, near: [110, 180], far: [250, 80] },
      { frame: 23, near: [64, 180], far: [250, 80] },
    ],
  }
  const timeline = await prepareWork(dir, config)
  riggingClip(dir, true, order)
  const { trajectory } = await trackWork(dir, timeline, config, [])
  assert.equal(trajectory.trackedFrames, 23)
  assert.ok(trajectory.keys.every((k) => Math.abs(k.dx + (2 * k.frameIndex) / 480) < 0.01))
  riggingClip(dir, true, order.with(11, 11).with(12, 12))
  await assert.rejects(trackWork(dir, timeline, config, []), { code: 'DEPTH_FRAME_VALUES_INVALID' })
})
