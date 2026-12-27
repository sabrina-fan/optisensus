import { isRecord } from '../src/mp-005-contract-base.ts'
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
    const samples = await makeSamples(workDir, ctx)
    const fixture = voiceFixture(workDir, ctx, samples)
    await assertMixes(fixture.input)
    enableNarration(fixture, samples)
    await assertAlignment(fixture.input)
    await assertOffsetRejected(fixture.input, samples)
  } finally {
    await cleanupSandboxScratch(scratch)
  }
})
