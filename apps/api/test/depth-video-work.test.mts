import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { prepareWork, trackWork } from '../src/depth-video-work.ts'

function clip(dir: string, depth: boolean, reversed = false, count = 90, camera = false) {
  const width = 480,
    height = 270
  const bytes = Buffer.alloc(width * height * count)
  for (let i = 0; i < count; i++) {
    const t = reversed ? 89 - i : i
    const x0 = 20 + (t % 30) * 2
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const inside = t < 60 && x >= x0 && x < x0 + 90 && y >= 30 && y < 140
        const texture = (((x - x0) >> 3) ^ (y >> 3)) & 1
        const background =
          t >= 60 ? 120 : (t < 30 ? 24 : 90) + ((((x - (camera ? t : 0)) >> 3) ^ (y >> 3)) & 1) * 20
        bytes[(i * height + y) * width + x] = depth
          ? inside
            ? 225
            : 15
          : inside
            ? 165 + texture * 85
            : background
      }
  }
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-s',
      '480x270',
      '-r',
      '30',
      '-i',
      'pipe:0',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      depth ? 'libx265' : 'libx264',
      '-threads',
      '1',
      ...(depth ? ['-x265-params', 'pools=none:frame-threads=1:log-level=error'] : []),
      depth ? 'depth.mp4' : 'source.mp4',
    ],
    { cwd: dir, input: bytes, timeout: 20000 },
  )
}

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

import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const { DepthService } = (await import(
  new URL('../dist/depth.service.js', import.meta.url).href
)) as typeof import('../src/depth.service.js')
const { jobData, toJobRecord } = (await import(
  new URL('../dist/depth-store-records.js', import.meta.url).href
)) as typeof import('../src/depth-store-records.js')
import {
  canvasDocumentOf,
  SOURCE_ASSET,
  SOURCE_VERSION,
  CANVAS_SOURCE_NODE,
} from './support/depth-http-fixture-data.mts'
const { AccessError } = (await import(
  new URL('../dist/access-policy.js', import.meta.url).href
)) as typeof import('../src/access-policy.js')
const { canonicalJson, sha256Hex } = (await import(
  new URL('../dist/mp-003-contract.js', import.meta.url).href
)) as typeof import('../src/mp-003-contract.js')

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')

import { applyDepthToShots } from '../src/remake-plan/controls.ts'
for (const scenario of [
  'remake',
  'canvas',
  'no-foreground',
  'wrong-model',
  'wrong-digest',
  'revoked',
  'over-limit',
  'cancel-late',
  'expired',
  'other-project',
]) {
  const trigger = ['canvas', 'cancel-late'].includes(scenario) ? 'canvas' : 'remake'
  test('DepthService controlled work order / ' + scenario, { timeout: 60000 }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'depth-service-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    clip(dir, false)
    clip(dir, true)
    const source = await readFile(join(dir, 'source.mp4'))
    const depth = await readFile(join(dir, 'depth.mp4'))
    const files = new Map([
      [SOURCE_VERSION, source],
      ['hevc', depth],
    ])
    t.mock.method(globalThis, 'fetch', async (raw: string, options: RequestInit) => {
      const url = new URL(raw)
      assert.equal(url.origin, 'http://127.0.0.1')
      const id = url.pathname.slice(1)
      if (options.method === 'PUT') {
        files.set(id, Buffer.from(options.body as Uint8Array))
        return new Response(null)
      }
      return new Response(files.get(id), { headers: { 'content-type': 'video/mp4' } })
    })
    const contentType = 'video/mp4'
    const assetId = SOURCE_ASSET,
      versionId = SOURCE_VERSION,
      projectId = 'project'
    const link = {
      assetId,
      platformVersionId: versionId,
      sha256: digest(source),
      byteSize: source.length,
      contentType,
    }
    const assets = {
      store: async () => ({
        assetById: () => ({
          id: assetId,
          status: 'active',
          projectId: scenario === 'other-project' ? 'other' : projectId,
        }),
        referenceFor: () => null,
        versionLinksForAsset: () => [link],
        versionLinkByPlatformId: () => link,
      }),
    }
    const reference = {
      ...link,
      id: 'ref',
      sourceVersionId: versionId,
      sourceObjectVersion: 'obj',
      probe: {
        assetVersionId: versionId,
        sourceObjectVersion: 'obj',
        width: 480,
        height: 270,
        codedWidth: 480,
        codedHeight: 270,
        rotation: 0,
        firstPts: 0,
        durationPts: 270000,
        timeBaseNumerator: 1,
        timeBaseDenominator: 90000,
        frameRateNumerator: 30,
        frameRateDenominator: 1,
        endConfirmed: true,
        hasAudio: false,
        videoCodec: 'h264',
        formatName: 'mp4',
      },
    }
    const platform = {
      issueReadGrant: (_: unknown, id: string) => ({
        versionId: id,
        method: 'GET',
        purpose: 'transfer',
        expiresAt: new Date(
          Date.now() + (scenario === 'expired' && id === 'hevc' ? -1000 : 60000),
        ).toISOString(),
        url: 'http://127.0.0.1/' + id,
      }),
      createUpload: (_: unknown, input: { retentionClass: string; byteSize: number }) => ({
        ...input,
        uploadId: input.retentionClass,
        partCount: 1,
        partSizeBytes: input.byteSize,
        uploadGrant: { url: 'http://127.0.0.1/' + input.retentionClass },
      }),
      completeUpload: (_: unknown, id: string) => ({
        version: {
          versionId: id,
          sha256: digest(files.get(id)!),
          byteSize: files.get(id)!.length,
          status: 'ready',
          contentType: id === 'temp' ? contentType : 'video/x-msvideo',
        },
      }),
      acquireHold: () => {},
    }
    const profile = {
      purpose: 'vision.depth',
      profileKey: 'depth-mk',
      modelId: 'mk',
      configVersion: 3,
      provider: 'volcengine-mediakit',
      available: true,
      authorization: {
        authorized: scenario !== 'revoked',
        state: scenario === 'revoked' ? 'revoked' : 'active',
        expiresAt: null,
      },
      inputDigest: '',
      parameters: {},
    }
    let submissions = 0,
      lookups = 0
    function sample() {
      return { assetVersionId: 'temp', digest: digest(files.get('temp')!), mediaType: contentType }
    }
    const model = {
      listCapabilities: () => [profile],
      submitInvocation: (_: unknown, request: unknown) => {
        submissions++
        assert.deepEqual(request, {
          purpose: 'vision.depth',
          profileKey: 'depth-mk',
          expectedModel: { modelId: 'mk', configVersion: 3 },
          idempotencyKey: 'once',
          parameters: {},
          input: {
            mediaTool: {
              kind: 'video-depth',
              sample: sample(),
              width: 480,
              height: 270,
              durationMs: 3000,
              frameCount: 90,
              fpsNumerator: 30,
              fpsDenominator: 1,
            },
          },
        })
        profile.inputDigest = sha256Hex(canonicalJson((request as { input: unknown }).input))
        if (trigger === 'remake') throw new AccessError('MODEL_PROVIDER_UNAVAILABLE', 'lost', 503, 'lost')
        return { invocation: { ...profile, invocationId: 'order', status: 'running' } }
      },
      cancelInvocation: () => ({ ...profile, invocationId: 'order', status: 'succeeded' }),
      lookupInvocation: () => {
        lookups++
        return { ...profile, invocationId: 'order', status: 'running' }
      },
      getInvocation: () => ({
        ...profile,
        configVersion: scenario === 'wrong-model' ? 4 : 3,
        inputDigest: scenario === 'wrong-digest' ? 'c'.repeat(64) : profile.inputDigest,
        invocationId: 'order',
        status: 'succeeded',
        output: {
          kind: 'video-depth',
          sample: sample(),
          durationMs: 3000,
          codec: 'hevc',
          representation: 'relative-grayscale',
          artifact: {
            platformVersionId: 'hevc',
            digest: digest(depth),
            mediaType: contentType,
            byteSize: depth.length,
          },
        },
      }),
    }
    const route = { workspaceId: 'ws', projectId, workbench: 'ic', cookieHeader: undefined } as const
    const access = {
      authorizeProjectScope: () => ({
        ...route,
        userId: 'user',
        ownerNamespace: 'owner',
        project: { id: projectId },
        canWrite: true,
      }),
    }
    let saved: ReturnType<typeof toJobRecord>
    const store = {
      findCanvas: () => ({ id: 'canvas', version: 1, status: 'active', document: canvasDocumentOf() }),
      findJobByKey: () => saved,
      findJob: () => saved,
      createJob: (job: typeof saved) => {
        const row = jobData(job, {})
        assert.equal(row.frameIntervalMs, 33)
        saved = toJobRecord(row)
        assert.equal(saved.frameIntervalMs, 1000 / 30)
        return { record: saved, created: true }
      },
      updatePendingJob: (_: unknown, _id: string, patch: object) => (saved = { ...saved, ...patch }),
      createOutbox: () => {},
      completeJob: (input: typeof saved & { canvas?: { expectedVersion: number } }) => {
        if (trigger === 'canvas') assert.equal(input.canvas?.expectedVersion, 1)
        saved = {
          ...saved,
          status: 'succeeded',
          result: input.result,
          writeback: input.writeback,
          invocations: input.invocations,
        }
        return { outcome: 'succeeded', job: saved }
      },
    }
    const service = new DepthService(
      access as never,
      { forAssets: () => platform, forModel: () => model } as never,
      assets as never,
      { store: () => ({ findReference: () => reference }) } as never,
      { store: () => store } as never,
    )
    const body = {
      trigger,
      assetId,
      versionId,
      idempotencyKey: 'once',
      profileKey: 'depth-mk',
      frameCount: 30,
      frameIntervalMs: 100,
      parameters: {
        videoDepth: {
          cuts: [30, 60],
          calibration: [
            { frame: 0, near: [40, 60], far: [5, 5] },
            { frame: 29, near: [100, 60], far: [5, 5] },
          ],
        },
      },
      ...(trigger === 'canvas'
        ? { sourceNodeId: CANVAS_SOURCE_NODE, canvasId: 'canvas', expectedVersion: 1 }
        : { referenceId: 'ref' }),
    }
    if (scenario === 'no-foreground')
      body.parameters.videoDepth.cuts = Array.from({ length: 89 }, (_, i) => i + 1)
    if (scenario === 'other-project') {
      await assert.rejects(service.submit(route, body), { code: 'ASSET_FORBIDDEN' })
      assert.equal(submissions, 0)
      return
    }
    if (scenario === 'revoked') {
      await assert.rejects(service.submit(route, body), { code: 'INVALID_DEPTH_REQUEST' })
      assert.equal(submissions, 0)
      assert.equal(files.has('temp'), false)
      return
    }
    if (scenario === 'over-limit') {
      await assert.rejects(service.submit(route, { ...body, frameCount: 5401 }), {
        code: 'INVALID_DEPTH_REQUEST',
      })
      assert.equal(submissions, 0)
      assert.equal(files.has('temp'), false)
      return
    }
    assert.equal((await service.submit(route, body)).status, 202)
    assert.equal((await service.submit(route, body)).status, 200)
    if (scenario === 'cancel-late') await service.cancelJob(route, saved!.id)
    const reply = await service.reconcileJob(route, saved!.id)
    if (scenario === 'cancel-late' || scenario === 'expired') {
      assert.equal(saved!.status, scenario === 'cancel-late' ? 'cancelled' : 'failed')
      assert.equal(
        saved!.error?.code,
        scenario === 'cancel-late' ? 'DEPTH_CANCELLED' : 'DEPTH_SAMPLE_MISMATCH',
      )
      assert.equal(files.has('result'), false)
      return
    }
    assert.equal(reply.status, 200)
    if (['no-foreground', 'wrong-model', 'wrong-digest'].includes(scenario)) {
      assert.equal(saved!.status, 'failed')
      assert.equal(
        saved!.error?.code,
        scenario === 'no-foreground' ? 'DEPTH_TRAJECTORY_INCOMPLETE' : 'DEPTH_OUTPUT_INVALID',
      )
      assert.equal(files.has('result'), false)
      return
    }
    assert.equal(saved!.status, 'succeeded')
    assert.equal(saved!.result?.source.assetVersionId, versionId)
    assert.equal(saved!.result?.trajectory.trackedFrames, 58)
    assert.equal(saved!.result?.depthVideo.sha256, digest(files.get('result')!))
    assert.equal(submissions, 1)
    assert.equal(lookups, trigger === 'remake' ? 1 : 0)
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
    function scale(name: string, filter: string) {
      execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-y',
          '-i',
          name + '.mp4',
          '-vf',
          filter + ',scale=1280:720',
          '-threads',
          '1',
          '-c:v',
          name === 'depth' ? 'libx265' : 'libx264',
          ...(name === 'depth' ? ['-x265-params', 'pools=none:frame-threads=1:log-level=error'] : []),
          'scaled.mp4',
        ],
        { cwd: dir, timeout: 20000 },
      )
      return import('node:fs/promises').then((fs) =>
        fs.rename(join(dir, 'scaled.mp4'), join(dir, name + '.mp4')),
      )
    }
    await scale('source', 'null')
    await scale('depth', 'negate')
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
