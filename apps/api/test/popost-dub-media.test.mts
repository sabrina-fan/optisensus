import type { ModelGatewayApi } from '../src/platform-gateway-types.ts'
import { isRecord } from '../src/mp-005-contract-base.ts'
import { digestOf } from '../src/popost/canonical.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { writeFile, readFile } from 'node:fs/promises'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { resolveTools } from '../src/render/engine-support.ts'
import { planVoiceScenes, type VoicePlanInput } from '../src/popost/voice-plan.ts'
import { soundtrack } from '../src/popost/dub-media.ts'
import { readZipEntries } from './support/popost-fixtures.mts'
import { buildRenderZip } from '../src/popost/package.ts'
import { encodeVideo, mixAudio } from '../src/popost/video-encode.ts'
import { sha256Hex } from '../src/popost/canonical.ts'
process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
test('六秒原版区间和分离混音进入成片轨，实录原速', async () => {
  const scratch = await createSandboxScratch()
  try {
    const { workDir, tmpDir, homeDir, configDir, cacheDir } = scratch
    const ctx = {
      deps: resolveTools(undefined),
      env: buildSandboxEnv({ tmpDir, homeDir, configDir, cacheDir }),
      deadline: Date.now() + 45000,
      job: createSandboxJob(scratch),
    }
    const samples = new Map<string, Buffer>()
    for (const [id, hz] of [
      ['source', 400],
      ['record', 800],
      ['background', 1200],
    ] as const) {
      const path = join(workDir, id + '.wav')
      execFileSync(
        ctx.deps.ffmpegPath,
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          `sine=frequency=${hz}:sample_rate=48000:duration=6`,
          '-af',
          'pan=stereo|c0=c0|c1=c0',
          '-ac',
          '2',
          path,
        ],
        { timeout: 8000 },
      )
      samples.set(id, await readFile(path))
    }
    const timestamp = '2026-01-01T00:00:00Z'
    const unexpected = (): never => assert.fail('unexpected gateway call')
    const downloadInput = async (_: unknown, versionId: string) => {
      const bytes = samples.get(versionId)!
      return {
        bytes,
        version: {
          versionId,
          fileName: versionId,
          retentionClass: 'test',
          createdAt: timestamp,
          graceUntil: '2026-01-02T00:00:00Z',
          retentionUntil: '2026-01-03T00:00:00Z',
          status: 'ready',
          contentType: 'audio/wav',
          byteSize: bytes.length,
          sha256: sha256Hex(bytes),
        },
      }
    }
    const settings: NonNullable<VoicePlanInput['spec']['dub']> = {
      mode: 'compatible',
      align: false,
      scene: 'Audio',
      vadProfile: 'vad',
      separationProfile: 'sep',
      sourceVersionId: 'source',
      volume: 80,
    }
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
          profileKey: purpose === 'speech.vad' ? 'vad' : 'sep',
          provider: 'volcengine-mediakit',
          modelId: 'm',
          configVersion: 1,
          available: true,
          authorization: { state: 'active', authorized: true, expiresAt: null },
        },
      ],
      lookupInvocation: async () => {
        throw Object.assign(new Error(), { code: 'MODEL_INVOCATION_NOT_FOUND' })
      },
      submitInvocation: async (_, request) => {
        const tool = request.input.mediaTool
        assert.ok(isRecord(tool))
        const output = {
          kind: tool.kind,
          sample: tool.sample,
          durationMs: 6000,
          ...(tool.scene
            ? {
                scene: 'Audio',
                tracks: ['record', 'background'].map((id) => ({
                  role: id === 'record' ? 'voice' : id,
                  artifact: {
                    platformVersionId: id,
                    digest: sha256Hex(samples.get(id)!),
                    mediaType: 'audio/wav',
                    byteSize: samples.get(id)!.length,
                  },
                })),
              }
            : {
                precisionMs: 10,
                segments: [
                  { startMs: 100, endMs: 1630 },
                  { startMs: 3110, endMs: 4700 },
                ],
              }),
        }
        return {
          replayed: false,
          invocation: {
            ...request,
            usageId: null,
            credentialAlias: 'test',
            providerRequestId: null,
            error: null,
            usage: null,
            stream: null,
            createdAt: timestamp,
            updatedAt: timestamp,
            completedAt: timestamp,
            inputDigest: digestOf(request.input),
            provider: 'volcengine-mediakit',
            modelId: 'm',
            configVersion: 1,
            status: 'succeeded',
            cancelRequested: false,
            invocationId: 'test',
            output,
          },
        }
      },
    }
    const platform: Pick<VoicePlanInput['platform'], 'downloadInput'> = { downloadInput }
    const speechPort: Pick<VoicePlanInput['speech'], 'dubGateway' | 'synthesize'> = {
      dubGateway: () => ({ model, trace: 't' }),
      synthesize: unexpected,
    }
    const input: VoicePlanInput = {
      caller: { ownerNamespace: 'n', actorId: 'u' },
      orders: { find: unexpected, save: unexpected },
      snapshotDigest: 'a'.repeat(64),
      ctx,
      workDir,
      assetsDir: workDir,
      scope: {
        userId: 'u',
        ownerNamespace: 'n',
        workspaceId: 'w',
        projectId: 'p',
        workbench: 'ic',
        role: 'member',
        canWrite: true,
      },
      // The planner only calls these checked ports on the injected service instances.
      platform: platform as VoicePlanInput['platform'],
      speech: speechPort as VoicePlanInput['speech'],
      spec: {
        format: 'video',
        width: 160,
        height: 90,
        fps: 30,
        dub: settings,
        style: 'signal',
        fontFamily: 'demo',
        script: null,
        voice: { enabled: false, voice: null, profileKey: null, parameters: {} },
        scenes: [
          {
            seconds: 6,
            audioVersionId: 'record',
            heading: '',
            body: '',
            narration: null,
            visualVersionId: null,
          },
        ],
      },
    }
    for (const mode of ['compatible', 'separate', 'golden'] as const) {
      settings.mode = mode === 'golden' ? 'compatible' : mode
      const { scenes } = await planVoiceScenes(input)
      assert.equal(scenes[0]?.audio?.rate, 1)
      if (mode === 'golden')
        await soundtrack(
          input,
          [join(workDir, 'source.wav')],
          80,
          [
            { startMs: 100, endMs: 1628 },
            { startMs: 3108, endMs: 4700 },
          ],
          6,
        )
      const path = await mixAudio({ voices: scenes, workDir, ctx }, '6')
      const pcm = execFileSync(
        ctx.deps.ffmpegPath,
        ['-v', 'error', '-i', path, '-ac', '1', '-f', 's16le', '-'],
        { timeout: 8000 },
      )
      const level = (hz: number, sec: number) => {
        let sum = 0
        for (let i = 0; i < 4800; i++)
          sum += pcm.readInt16LE((sec * 48000 + i) * 2) * Math.sin((2 * Math.PI * hz * i) / 48000)
        return sum / 2400
      }
      assert.ok(level(800, 5) > 1800)
      if (mode !== 'separate') {
        for (const sec of [1, 4]) assert.ok(Math.abs(level(400, sec) / level(400, 2) - 0.035 / 0.75) < 0.003)
      } else {
        assert.ok(level(1200, 2) > 3000)
        assert.ok(Math.abs(level(400, 2)) < 2)
        execFileSync(
          ctx.deps.ffmpegPath,
          [
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            'color=blue:size=160x90:duration=6:rate=30',
            '-start_number',
            '0',
            join(workDir, 'frame-%05d.jpg'),
          ],
          { timeout: 8000 },
        )
        await writeFile(join(workDir, 'scene.html'), '<html></html>')
        const captures = [
          {
            index: 0,
            htmlRelative: 'scene.html',
            overlay: false,
            font: {
              requested: 'demo',
              rendered: [],
              matched: true,
              fallback: false,
              approved: true as const,
              license: 'demo',
            },
            framesDir: workDir,
            overlayDir: null,
            pagePath: null,
          },
        ]
        const render = { ctx, workDir, voices: scenes, captures, visuals: [null], spec: input.spec }
        const { movie, pages } = await encodeVideo(render)
        const zip = readZipEntries(
          await buildRenderZip({
            ...render,
            manifest: {},
            projectRoot: workDir,
            pages,
            movieBytes: movie.bytes,
          }),
        )
        assert.deepEqual(zip.get('movie.mp4'), movie.bytes)
        assert.deepEqual(
          zip.get('project/assets/soundtrack.wav'),
          await readFile(join(workDir, 'soundtrack.wav')),
        )
        const video: unknown = JSON.parse(zip.get('project/video.json')!.toString())
        assert.ok(isRecord(video) && Array.isArray(video.tracks))
        assert.equal(video.tracks.length, 2)
        const track: unknown = video.tracks[1]
        assert.ok(isRecord(track))
        assert.equal(track.material, 'reference-audio')
        assert.equal(movie.frames, 180)
      }
    }
    settings.mode = 'compatible'
    settings.volume = 0
    settings.align = true
    const voice = input.spec.voice
    Object.assign(voice, { enabled: true, voice: 'demo', profileKey: 'demo' })
    input.spec.scenes = [
      {
        seconds: 6,
        audioVersionId: null,
        narration: '合成测试',
        heading: '',
        body: '',
        visualVersionId: null,
      },
    ]
    const speech = samples.get('record')!
    speechPort.synthesize = async ({ profileKey, voice, text, parameters }) => ({
      synthesisId: 'demo',
      usageId: null,
      status: 'succeeded',
      purpose: 'speech.synthesize',
      profileKey,
      voice,
      text,
      parameters,
      rate: 1,
      modelInvocationId: null,
      metering: { characters: text.length, providerCharacters: null },
      error: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      completedAt: timestamp,
      audio: {
        format: 'wav',
        contentType: 'audio/wav',
        sampleRate: 48000,
        channels: 2,
        codec: 'pcm_s16le',
        versionId: 'record',
        sha256: sha256Hex(speech),
        byteSize: speech.length,
        durationPts: 288000,
        timeBaseNumerator: 1,
        timeBaseDenominator: 48000,
      },
    })
    const plan = await planVoiceScenes(input)
    const scene = plan.scenes[0]!
    assert.equal(scene.audio?.delayMs, 100)
    assert.equal(scene.audio?.rate, 1.32272)
    const auto = execFileSync(
      ctx.deps.ffmpegPath,
      ['-v', 'error', '-i', scene.wavPath!, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'],
      { timeout: 8000 },
    )
    assert.ok(auto.subarray(0, 9000).every((b) => b === 0))
    assert.ok(auto.subarray(10000, 20000).some((b) => b !== 0))
    assert.ok(auto.length / 96000 > 4.55 && auto.length / 96000 < 4.75)
    input.spec.scenes = [
      { ...input.spec.scenes[0]!, seconds: 3, audioVersionId: 'record' },
      { ...input.spec.scenes[0]!, seconds: 3 },
    ]
    await assert.rejects(planVoiceScenes(input), /第 1 镜配音/)
    const offset = join(workDir, 'offset.mp4')
    execFileSync(
      ctx.deps.ffmpegPath,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=red:size=64x64:duration=6',
        '-itsoffset',
        '0.25',
        '-f',
        'lavfi',
        '-i',
        'sine=duration=5.75',
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        offset,
      ],
      { timeout: 8000 },
    )
    samples.set('source', await readFile(offset))
    await assert.rejects(planVoiceScenes(input), /起点/)
  } finally {
    await cleanupSandboxScratch(scratch)
  }
})
