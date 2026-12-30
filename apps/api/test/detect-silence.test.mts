import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { createSandboxScratch, cleanupSandboxScratch } from '../src/render/scratch.ts'
import { resolveTools } from '../src/render/engine-support.ts'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, test } from 'node:test'
import { detectSilence } from '../src/render/detect-silence.ts'
import { syntheticSpeechWav } from './support/book-studio-fixture.mts'

const jm = { noiseDb: -40, minDurationMs: 1500 }
const cy = { noiseDb: -45, minDurationMs: 620 }
const root = await mkdtemp(join(tmpdir(), 'silence test-'))
process.env.OPTISENSUS_RENDER_WORK_ROOT = root
process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
afterEach(async () => assert.deepEqual(await readdir(root), []))
after(() => rm(root, { recursive: true, force: true }))

function audio(...durations: number[]) {
  const bytes = syntheticSpeechWav(durations.reduce((a, b) => a + b, 0) / 1000)
  let offset = 44
  for (const [i, ms] of durations.entries()) {
    const end = offset + ms * 32
    if (i % 2 === 0) bytes.fill(0, offset, end)
    offset = end
  }
  return bytes
}

test('MP-006 同一段 1 秒和 2 秒停顿按两台阈值分别判定，重复检测不改原音', async () => {
  const bytes = audio(0, 500, 1000, 500, 2000, 500)
  const original = Buffer.from(bytes)
  const long = { beginMs: 2000, endMs: 4000 }
  const expected = { durationMs: 4500, intervals: [long] }
  assert.deepEqual(await detectSilence(bytes, jm), expected)
  assert.deepEqual(await detectSilence(bytes, cy), {
    durationMs: 4500,
    intervals: [{ beginMs: 500, endMs: 1500 }, long],
  })
  assert.deepEqual(await detectSilence(bytes, jm), expected)
  assert.deepEqual(bytes, original)
})

test('首尾、整段静音和时长下界，短一毫秒不算', async () => {
  for (const settings of [jm, cy]) {
    const durationMs = settings.minDurationMs
    assert.deepEqual(await detectSilence(audio(durationMs), settings), {
      durationMs,
      intervals: [{ beginMs: 0, endMs: durationMs }],
    })
    assert.deepEqual(await detectSilence(audio(durationMs - 1), settings), {
      durationMs: durationMs - 1,
      intervals: [],
    })
    assert.deepEqual(await detectSilence(audio(1700, 500, 2100), settings), {
      durationMs: 4300,
      intervals: [
        { beginMs: 0, endMs: 1700 },
        { beginMs: 2200, endMs: 4300 },
      ],
    })
  }
})

test('约 -42 dB 的音轨只被 JM 识别为静音', async () => {
  const bytes = audio(2000)
  for (let pos = 44; pos < bytes.length; pos += 2) bytes.writeInt16LE(250, pos)
  assert.deepEqual(await detectSilence(bytes, jm), {
    durationMs: 2000,
    intervals: [{ beginMs: 0, endMs: 2000 }],
  })
  assert.deepEqual(await detectSilence(bytes, cy), { durationMs: 2000, intervals: [] })
})

async function movie(codec: 'pcm_s16le' | 'aac' | null) {
  const scratch = await createSandboxScratch()
  try {
    const job = createSandboxJob(scratch)
    const path = join(scratch.outputDir, codec === 'aac' ? 'video.mp4' : 'video.mkv')
    await job.runCommand({
      toolRole: 'ffmpeg',
      command: resolveTools(undefined).ffmpegPath,
      env: buildSandboxEnv(scratch),
      args: [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=s=64x64:r=1:d=3',
        ...(codec ? ['-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono:d=2', '-c:a', codec] : []),
        '-threads',
        '1',
        '-c:v',
        'mpeg4',
        path,
      ],
      label: '合成静音测试视频',
      timeoutMs: 10000,
      maxOutputBytes: 1024 * 1024,
    })
    return await readFile(path)
  } finally {
    await cleanupSandboxScratch(scratch)
  }
}

test('按解码音轨时长闭合尾部，不把无轨视频当静音', async () => {
  assert.deepEqual(await detectSilence(await movie('pcm_s16le'), jm), {
    durationMs: 2000,
    intervals: [{ beginMs: 0, endMs: 2000 }],
  })
  await assert.rejects(detectSilence(await movie(null), cy), { code: 'RENDER_AUDIO_INVALID' })
})

test('MP4 中的 AAC 尾帧按解码长度闭合，误差不超过一个 1024 样本帧', async () => {
  const result = await detectSilence(await movie('aac'), cy)
  assert.ok(Math.abs(result.durationMs - 2000) <= 64)
  assert.deepEqual(result.intervals, [{ beginMs: 0, endMs: result.durationMs }])
})

test('拒绝空输入、非媒体和引用其他文件的播放列表', async () => {
  for (const bytes of [
    Buffer.alloc(0),
    Buffer.from('not audio'),
    Buffer.from('ffconcat version 1.0\nfile ../outside.wav\n'),
  ])
    await assert.rejects(detectSilence(bytes, jm), { code: 'RENDER_AUDIO_INVALID' })
})

test('阈值遵循 MP-006，参数不能注入滤镜，异步执行前固定选项', async () => {
  const bytes = audio(1000)
  for (const noiseDb of [NaN, Infinity, -81, -9, '-40dB,volume=0' as unknown as number])
    await assert.rejects(detectSilence(bytes, { ...jm, noiseDb }), { code: 'INVALID_INPUT' })
  for (const minDurationMs of [49, 620.5, 60001])
    await assert.rejects(detectSilence(bytes, { ...jm, minDurationMs }), { code: 'INVALID_INPUT' })
  const options = { ...cy }
  const result = detectSilence(bytes, options)
  options.minDurationMs = 1500
  assert.deepEqual(await result, { durationMs: 1000, intervals: [{ beginMs: 0, endMs: 1000 }] })
})

test('许可关闭和生产使用 local 驱动均阻断', async () => {
  const bytes = audio(2000)
  const env = process.env
  try {
    process.env = { ...env, OPTISENSUS_RENDER_APPROVALS: JSON.stringify({ ffmpeg: { approved: false } }) }
    await assert.rejects(detectSilence(bytes, cy), { code: 'RENDER_LICENSE_BLOCKED' })
    process.env = { ...env, NODE_ENV: 'production' }
    await assert.rejects(detectSilence(bytes, cy), { code: 'RENDER_SANDBOX_UNAVAILABLE' })
  } finally {
    process.env = env
  }
})

test('超过检测期限时中止并清理', async (t) => {
  const now = Date.now()
  const result = detectSilence(audio(2000), cy)
  t.mock.method(Date, 'now', () => now + 180000)
  await assert.rejects(result, { code: 'RENDER_TIMEOUT' })
})

test('长序列首尾均保留，超出输出上限拒绝返回残缺区间', async () => {
  const settings = { noiseDb: -45, minDurationMs: 50 }
  function repeated(count: number) {
    return audio(...Array.from({ length: count }, () => [50, 10]).flat())
  }
  const { intervals } = await detectSilence(repeated(200), settings)
  assert.equal(intervals.length, 200)
  assert.deepEqual(intervals[0], { beginMs: 0, endMs: 50 })
  assert.deepEqual(intervals.at(-1), { beginMs: 11940, endMs: 11990 })
  await assert.rejects(detectSilence(repeated(8500), settings), { code: 'RENDER_AUDIO_INVALID' })
})
