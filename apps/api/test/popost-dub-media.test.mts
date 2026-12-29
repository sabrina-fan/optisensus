import { isRecord } from '../src/mp-005-contract-base.ts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { studio, verifyClock } from './mp-vad-mix-fixture.mts'
import { planVoiceScenes, type VoicePlanInput } from '../src/popost/voice-plan.ts'
import { soundtrack } from '../src/popost/dub-media.ts'
import { readZipEntries } from './support/popost-fixtures.mts'
import { buildRenderZip } from '../src/popost/package.ts'
import { encodeVideo, mixAudio } from '../src/popost/video-encode.ts'
import { makeSamples, voiceFixture, enableNarration } from './popost-dub-media-fixtures.mts'
process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
async function blueFrames({ workDir, ctx }: VoicePlanInput) {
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
  return [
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
}

async function assertExport(
  input: VoicePlanInput,
  scenes: Awaited<ReturnType<typeof planVoiceScenes>>['scenes'],
) {
  const { workDir, ctx } = input
  const captures = await blueFrames(input)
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
  assert.deepEqual(zip.get('project/assets/soundtrack.wav'), await readFile(join(workDir, 'soundtrack.wav')))
  const video: unknown = JSON.parse(zip.get('project/video.json')!.toString())
  assert.ok(isRecord(video) && Array.isArray(video.tracks))
  assert.equal(video.tracks.length, 2)
  const track: unknown = video.tracks[1]
  assert.ok(isRecord(track))
  assert.equal(track.material, 'reference-audio')
  assert.equal(movie.frames, 180)
  return movie.path
}

async function assertMixes(input: VoicePlanInput) {
  const { workDir, ctx } = input
  const settings = input.spec.dub!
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
      await assertExport(input, scenes)
    }
  }
}

async function assertAlignment(input: VoicePlanInput) {
  const { ctx } = input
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
}

async function assertOffsetRejected(input: VoicePlanInput, samples: Map<string, Buffer>) {
  const { workDir, ctx } = input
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
}

async function assertThreeTrackMix(input: VoicePlanInput) {
  const { workDir, ctx } = input
  const plan = await planVoiceScenes(input)
  assert.deepEqual(
    plan.scenes[0]?.dub?.audit.backgrounds.map((artifact) => artifact.platformVersionId),
    ['background', 'sfx'],
  )
  const path = await mixAudio({ voices: plan.scenes, workDir, ctx }, '6')
  const decode = (file: string) =>
    execFileSync(
      ctx.deps.ffmpegPath,
      ['-v', 'error', '-i', file, '-ac', '2', '-ar', '48000', '-f', 's16le', '-'],
      { timeout: 8000, maxBuffer: 2_000_000 },
    )
  const pcm = decode(path)
  verifyClock(path, 48000, 2)
  assert.equal(pcm.length, 6 * 48000 * 2 * 2)
  for (const channel of [0, 1]) verifyChannel(pcm, channel, false)
  const movie = decode(await assertExport(input, plan.scenes))
  for (const channel of [0, 1]) verifyChannel(movie, channel, true)
}

function verifyChannel(pcm: Buffer, channel: number, aac: boolean) {
  // A 10 ms window contains whole cycles of every marker and fits inside a 12 ms effect.
  for (const startMs of [500, 1121, 2191, 5000]) {
    const amplitude = (hz: number) => {
      let sum = 0
      for (let i = startMs * 48; i < (startMs + 10) * 48; i++)
        sum += pcm.readInt16LE(i * 4 + channel * 2) * Math.sin((2 * Math.PI * hz * i) / 48000)
      return sum / 240
    }
    const levels = {
      channel,
      startMs,
      original: amplitude(400),
      voice: amplitude(800),
      music: amplitude(1200),
      sfx: amplitude(1600),
    }
    const diagnostic = JSON.stringify({ aac, ...levels })
    // PCM checks quantization. For lossy AAC use the fixture's ±10% gain band and a 1% leakage limit.
    const absent = aac ? 40 : 2
    const present = aac ? 327 : 80
    const effect = startMs === 1121 || startMs === 2191
    assert.ok(Math.abs(levels.original) < absent, diagnostic)
    assert.ok(Math.abs(levels.voice - 4095 / Math.SQRT2) < (aac ? 300 : 80), diagnostic)
    assert.ok(Math.abs(levels.music - 3276) < present, diagnostic)
    assert.ok(Math.abs(levels.sfx - (effect ? 3276 : 0)) < (effect ? present : absent), diagnostic)
  }
}

async function threeTracks(t: TestContext, scene: 'Narrate' | 'Drama' | 'Game' = 'Narrate') {
  const { workDir, ctx, generate } = await studio(t)
  const samples = new Map<string, Buffer>()
  const original = 'sin(2*PI*400*t)*lt(t,1.6)'
  const music = 'sin(2*PI*1200*t)'
  const sfx = 'sin(2*PI*1600*t)*(between(t,1.12,1.132)+between(t,2.19,2.202))'
  const source = [original, music, sfx].join('+')
  const signals = { original, background: music, sfx, source, record: 'sin(2*PI*800*t)' }
  for (const [name, signal] of Object.entries(signals)) {
    const file = generate(name, `aevalsrc='0.125*(${signal})':s=48000`)
    samples.set(name, await readFile(file))
  }
  const { input, settings } = voiceFixture(workDir, ctx, samples)
  settings.mode = 'separate'
  settings.scene = scene
  return input
}

for (const scene of ['Narrate', 'Drama', 'Game'] as const) {
  test(scene + ' 三轨保留音乐和两次短音效，仅叠加新配音', async (t) => {
    const input = await threeTracks(t, scene)
    await assertThreeTrackMix(input)
  })
}

for (const invalid of ['background', 'sfx']) {
  test('Narrate 三轨拒绝摘要不符的 ' + invalid, async (t) => {
    const input = await threeTracks(t)
    const download = input.platform.downloadInput.bind(input.platform)
    let corrupted = false
    input.platform.downloadInput = async (...args) => {
      const result = await download(...args)
      if (args[1] !== invalid) return result
      corrupted = true
      return { ...result, version: { ...result.version, sha256: 'f'.repeat(64) } }
    }
    await assert.rejects(planVoiceScenes(input), {
      code: 'POPOST_MEDIA_INVALID',
      message: /分离背景轨不可用/u,
    })
    assert.ok(corrupted)
    assert.equal(existsSync(join(input.workDir, 'soundtrack.wav')), false)
  })
}

test('六秒原版区间和分离混音进入成片轨，实录原速', async (t) => {
  const { workDir, ctx } = await studio(t)
  const samples = await makeSamples(workDir, ctx)
  const fixture = voiceFixture(workDir, ctx, samples)
  await assertMixes(fixture.input)
  enableNarration(fixture, samples)
  await assertAlignment(fixture.input)
  await assertOffsetRejected(fixture.input, samples)
})
