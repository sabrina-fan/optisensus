import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ModelInvocationInput } from '../src/mp-005-contract.ts'
import type { ModelAuthorizationView, ModelInvocationView } from '../src/mp-005-views.ts'
import type { ModelGatewayApi } from '../src/platform-gateway-types.ts'
import { digestOf } from '../src/popost/canonical.ts'
import { analyzeDub, type DubRequest, type Interval } from '../src/popost/dub-gateway.ts'
import { soundtrack, type DubMediaInput } from '../src/popost/dub-media.ts'
import { probeMedia, type MediaContext } from '../src/popost/media-run.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { resolveTools } from '../src/render/engine-support.ts'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'

const sample = { assetVersionId: 'video', digest: 'a'.repeat(64), mediaType: 'video/mp4' }
const timestamp = '2026-01-01T00:00:00Z'
const profileKey = 'speech.vad'

function detected(segments: Interval[], changes: Record<string, unknown> = {}) {
  return {
    kind: 'detect-voice-activity',
    sample,
    durationMs: 6000,
    precisionMs: 10,
    segments,
    ...changes,
  }
}

function unexpected(): never {
  return assert.fail('unexpected gateway call')
}

function vadRequest(model: ModelGatewayApi): DubRequest {
  return {
    model,
    trace: 'test',
    scope: {
      ownerNamespace: 'owner',
      workspaceId: 'workspace',
      projectId: 'project',
      userId: 'user',
      workbench: 'ic',
    },
    sample,
    trackVersion: 'track-1',
    durationMs: 6000,
    hasAudio: true,
    automatic: false,
    volume: 100,
    settings: {
      mode: 'compatible',
      scene: 'Audio',
      align: false,
      vadProfile: profileKey,
      separationProfile: null,
    },
  }
}

function fixture(
  response: (request: ModelInvocationInput) => { status?: ModelInvocationView['status']; output: unknown },
) {
  const calls: ModelInvocationInput[] = []
  const authorization: ModelAuthorizationView = { state: 'active', authorized: true, expiresAt: null }
  const model: ModelGatewayApi = {
    getInvocation: unexpected,
    cancelInvocation: unexpected,
    getUsageDetail: unexpected,
    listCapabilities: async (_, { purpose = 'missing' }) => [
      {
        purpose,
        displayName: purpose,
        capabilities: [purpose],
        parameters: {},
        rateLimit: null,
        unavailableReason: null,
        profileKey,
        provider: 'volcengine-mediakit',
        modelId: 'detect-voice-activity',
        configVersion: 1,
        available: true,
        authorization,
      },
    ],
    lookupInvocation: async () => {
      throw Object.assign(new Error(), { code: 'MODEL_INVOCATION_NOT_FOUND' })
    },
    submitInvocation: async (_, request) => {
      calls.push(request)
      const expectedModel = request.expectedModel
      if (!expectedModel) throw Error('missing expected model')
      const answer = response(request)
      const status = answer.status ?? 'succeeded'
      const invocation: ModelInvocationView = {
        ...request,
        ...expectedModel,
        usageId: null,
        credentialAlias: 'test',
        providerRequestId: null,
        cancelRequested: false,
        error: status === 'failed' ? { code: 'FAILED', retryable: false } : null,
        usage: null,
        stream: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        completedAt: status === 'pending' || status === 'running' ? null : timestamp,
        inputDigest: digestOf(request.input),
        provider: 'volcengine-mediakit',
        invocationId: 'order',
        status,
        output: answer.output,
      }
      return { invocation, replayed: false }
    },
  }
  return { calls, input: vadRequest(model) }
}

test('VAD 在 160/250/60 ms 邻域保留 10 ms 原始边界且不二次过滤或补边', async () => {
  const segments = [
    { startMs: 0, endMs: 160 },
    { startMs: 260, endMs: 410 },
    { startMs: 650, endMs: 900 },
    { startMs: 900, endMs: 960 },
    { startMs: 950, endMs: 1000 },
  ]
  const { input, calls } = fixture(() => ({ output: detected(segments) }))
  const result = await analyzeDub(input)
  assert.equal(calls.length, 1)
  assert.deepEqual(result.vad?.segments, segments)
  assert.deepEqual(result.vad?.coverage, [
    { startMs: 0, endMs: 160 },
    { startMs: 260, endMs: 410 },
    { startMs: 650, endMs: 1000 },
  ])
  assert.deepEqual(result.vad?.unsupported, ['minSpeechMs', 'minSilenceMs', 'paddingMs'])
})

test('VAD 成功静音与失败、缺字段、非 10 ms 精度及越界回执分开处理', async () => {
  const silent = fixture(() => ({ output: detected([]) }))
  assert.deepEqual((await analyzeDub(silent.input)).vad?.segments, [])
  const failed = fixture(() => ({ status: 'failed', output: null }))
  await assert.rejects(analyzeDub(failed.input), { code: 'POPOST_MEDIA_INVALID' })
  for (const output of [
    detected([{ startMs: 0, endMs: 160 }], { precisionMs: 1 }),
    detected([{ startMs: 0, endMs: 160 }], { durationMs: 6041 }),
    detected([{ startMs: 5, endMs: 100 }]),
    detected([{ startMs: 0, endMs: 6010 }]),
    detected([
      { startMs: 100, endMs: 200 },
      { startMs: 90, endMs: 300 },
    ]),
    detected([{ startMs: 100, endMs: 100 }]),
    detected(Array.from({ length: 5001 }, (_, index) => ({ startMs: index * 10, endMs: (index + 1) * 10 }))),
    { ...detected([{ startMs: 0, endMs: 160 }]), url: 'https://example.invalid' },
    { kind: 'detect-voice-activity', sample, durationMs: 6000, precisionMs: 10 },
  ]) {
    const request = fixture(() => ({ output }))
    await assert.rejects(analyzeDub(request.input), { code: 'POPOST_MEDIA_INVALID' })
  }
})

function mediaContext(scratch: Awaited<ReturnType<typeof createSandboxScratch>>): MediaContext {
  return {
    deps: resolveTools(undefined),
    env: buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    }),
    deadline: Date.now() + 45000,
    job: createSandboxJob(scratch),
  }
}

function soundtrackInput(ctx: MediaContext, workDir: string): DubMediaInput {
  const unsupported = (): never => assert.fail('unexpected media port call')
  const platform = { downloadInput: unsupported } as unknown as DubMediaInput['platform']
  const speech = { dubGateway: unsupported, synthesize: unsupported } as unknown as DubMediaInput['speech']
  return {
    caller: { ownerNamespace: 'owner', actorId: 'user' },
    scope: {
      ownerNamespace: 'owner',
      workspaceId: 'workspace',
      projectId: 'project',
      userId: 'user',
      workbench: 'ic',
      role: 'member',
      canWrite: true,
    },
    platform,
    speech,
    ctx,
    workDir,
    assetsDir: workDir,
    spec: {
      format: 'video',
      width: 160,
      height: 90,
      fps: 30,
      style: 'signal',
      fontFamily: 'demo',
      script: null,
      voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
      scenes: [
        {
          seconds: 3,
          heading: '',
          body: '',
          narration: null,
          visualVersionId: null,
          audioVersionId: null,
        },
      ],
    },
  }
}

function pcm(path: string, ffmpeg: string): Int16Array {
  const bytes = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', path, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'],
    { timeout: 8000, maxBuffer: 16_000_000 },
  )
  const samples = new Int16Array(bytes.length / 2)
  for (let index = 0; index < samples.length; index++) samples[index] = bytes.readInt16LE(index * 2)
  return samples
}

function rms(audio: Int16Array, startMs: number, endMs: number): number {
  const start = startMs * 48
  const end = endMs * 48
  let sum = 0
  for (let index = start; index < end; index++) sum += audio[index]! * audio[index]!
  return Math.sqrt(sum / (end - start))
}

function toneAmplitude(audio: Int16Array, hz: number, startMs: number, endMs: number): number {
  const start = startMs * 48
  const end = endMs * 48
  let sine = 0
  let cosine = 0
  for (let index = start; index < end; index++) {
    const phase = (2 * Math.PI * hz * index) / 48000
    sine += audio[index]! * Math.sin(phase)
    cosine += audio[index]! * Math.cos(phase)
  }
  return (2 * Math.hypot(sine, cosine)) / (end - start)
}

test('真实 FFmpeg：44.1 kHz 重采样、重叠并集只衰减一次并乘总体音量', async () => {
  const scratch = await createSandboxScratch()
  try {
    const { workDir } = scratch
    const ctx = mediaContext(scratch)
    const source = join(workDir, 'source.wav')
    execFileSync(
      ctx.deps.ffmpegPath,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=44100:duration=3',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        source,
      ],
      { timeout: 8000 },
    )
    const vad = fixture(() => ({
      output: detected(
        [
          { startMs: 250, endMs: 1120 },
          { startMs: 1050, endMs: 2880 },
        ],
        { durationMs: 3000 },
      ),
    }))
    vad.input.durationMs = 3000
    const coverage = (await analyzeDub(vad.input)).vad!.coverage
    assert.deepEqual(coverage, [{ startMs: 250, endMs: 2880 }])
    const input = soundtrackInput(ctx, workDir)
    const render = async (volume: number, spans: Interval[]) => {
      const path = await soundtrack(input, [source], volume, spans, 3)
      return pcm(path, ctx.deps.ffmpegPath)
    }
    const empty100 = await render(100, [])
    const empty70 = await render(70, [])
    const covered70 = await render(70, coverage)
    const output = join(workDir, 'soundtrack.wav')
    const probed = await probeMedia(ctx, output)
    assert.equal(probed.audio?.sampleRate, 48000)
    assert.equal(probed.audio?.channels, 2)
    assert.ok(Math.abs((probed.audio?.durationSeconds ?? 0) - 3) < 0.002)
    const emptyRms = rms(empty100, 600, 800)
    assert.ok(Math.abs(toneAmplitude(empty100, 440, 600, 800) / emptyRms - Math.SQRT2) < 0.01)
    assert.ok(Math.abs(rms(empty70, 600, 800) / emptyRms - 0.7) < 0.005)
    assert.ok(Math.abs(rms(covered70, 0, 200) / rms(empty70, 0, 200) - 0.75) < 0.005)
    assert.ok(Math.abs(rms(covered70, 600, 800) / rms(empty70, 600, 800) - 0.035) < 0.002)
    assert.ok(Math.abs(rms(covered70, 1070, 1270) / rms(covered70, 600, 800) - 1) < 0.01)
  } finally {
    await cleanupSandboxScratch(scratch)
  }
})
