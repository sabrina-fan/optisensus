import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { sha256Hex } from '../src/popost/canonical.ts'
import type { Interval } from '../src/popost/dub-gateway.ts'
import { mixAudio } from '../src/popost/video-encode.ts'
import { planVoiceScenes } from '../src/popost/voice-plan.ts'
import { resolveTools } from '../src/render/engine-support.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { enableNarration, voiceFixture } from './popost-dub-media-fixtures.mts'

const timeout = 8000
const deps = resolveTools(undefined)
export function decode(path: string) {
  const raw = execFileSync(
    deps.ffmpegPath,
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-i',
      path,
      '-af',
      'pan=mono|c0=c0',
      '-ar',
      '48000',
      '-f',
      'f32le',
      '-',
    ],
    { timeout, maxBuffer: 2_000_000 },
  )
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
}

export function verifyClock(path: string, rate: number, channels = 1) {
  const clock = execFileSync(
    deps.ffprobePath,
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-show_entries',
      'stream=sample_rate,channels,duration_ts,time_base:packet=pts_time',
      '-read_intervals',
      '%+#1',
      '-of',
      'csv',
      path,
    ],
    { timeout, encoding: 'utf8' },
  )
  assert.deepEqual(clock.trim().split(/\r?\n/u), [
    'packet,0.000000',
    ['stream', rate, channels, '1/' + rate, rate * 6].join(','),
  ])
}

export async function studio(t: TestContext) {
  const scratch = await createSandboxScratch()
  t.after(() => cleanupSandboxScratch(scratch))
  const { workDir, tmpDir, homeDir, configDir, cacheDir } = scratch
  const ctx = {
    deps,
    env: buildSandboxEnv({ tmpDir, homeDir, configDir, cacheDir }),
    deadline: Date.now() + 45000,
    job: createSandboxJob(scratch),
  }
  function generate(name: string, filter: string, seconds = 6) {
    const path = join(workDir, name + '.wav')
    execFileSync(
      deps.ffmpegPath,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        filter,
        '-t',
        String(seconds),
        '-af',
        'pan=stereo|c0=c0|c1=c0',
        '-c:a',
        'pcm_s16le',
        path,
      ],
      { timeout },
    )
    return path
  }
  const marker = generate('marker', 'anoisesrc=r=48000:seed=787:amplitude=0.12,lowpass=f=3800', 0.3)
  return { workDir, ctx, generate, marker }
}

type Studio = Awaited<ReturnType<typeof studio>>
type MixCase = { source: string; segments: Interval[]; stems?: { voice: string; background: string } }

function replay(
  fixture: ReturnType<typeof voiceFixture>,
  samples: Map<string, Buffer>,
  segments: Interval[],
) {
  const { model } = fixture.speechPort.dubGateway(fixture.input.scope)
  const submit = model.submitInvocation.bind(model)
  model.submitInvocation = async (...args) => {
    const response = await submit(...args)
    const separation = args[1].purpose === 'audio.separation'
    const common = {
      sample: { assetVersionId: 'source', digest: sha256Hex(samples.get('source')!), mediaType: 'audio/wav' },
      durationMs: 6000,
    }
    const tracks = () =>
      ['background', 'voice'].map((role) => {
        const bytes = samples.get(role)!
        return {
          role,
          artifact: {
            platformVersionId: role,
            digest: sha256Hex(bytes),
            mediaType: 'audio/wav',
            byteSize: bytes.length,
          },
        }
      })
    response.invocation.output = separation
      ? { ...common, kind: 'separate-voice', scene: 'Audio', tracks: tracks() }
      : { ...common, kind: 'detect-voice-activity', precisionMs: 10, segments }
    return response
  }
}

export async function renderMix(studio: Studio, sample: MixCase) {
  const { workDir, ctx, marker } = studio
  const samples = new Map([
    ['source', readFileSync(sample.source)],
    ['record', readFileSync(marker)],
  ])
  if (sample.stems) {
    samples.set('voice', readFileSync(sample.stems.voice))
    samples.set('background', readFileSync(sample.stems.background))
  }
  const fixture = voiceFixture(workDir, ctx, samples)
  enableNarration(fixture, samples)
  const { input, settings, speechPort } = fixture
  settings.mode = sample.stems ? 'separate' : 'compatible'
  settings.volume = 80
  const synth = speechPort.synthesize.bind(speechPort)
  speechPort.synthesize = async (request) => {
    const result = await synth(request)
    assert.ok(result.audio)
    return { ...result, audio: { ...result.audio, durationPts: 14400 } }
  }
  input.spec.scenes = [1, 2].map((i) => ({ ...input.spec.scenes[0]!, seconds: 3, narration: '定位标记' + i }))
  replay(fixture, samples, sample.segments)
  const start = performance.now()
  const { scenes, totalFrames } = await planVoiceScenes(input)
  assert.equal(totalFrames, 180)
  const dub = scenes[0]!.dub!
  assert.ok(dub.bed)
  assert.deepEqual(dub.audit.vad?.segments, sample.segments)
  assert.deepEqual(
    dub.audit.backgrounds.map((a) => a.digest),
    sample.stems ? [sha256Hex(samples.get('background')!)] : [],
  )
  const path = await mixAudio({ voices: scenes, workDir, ctx }, '6')
  const elapsedMs = Math.round(performance.now() - start)
  verifyClock(path, 48000, 2)
  verifyClock(dub.bed, 48000, 2)
  return { input, elapsedMs, scenes, bed: decode(dub.bed), mix: decode(path), marker: decode(marker) }
}
