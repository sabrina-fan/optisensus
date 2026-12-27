import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { assertComposedClip, probeClip, sha256Of, withTempFile } from './support/jm-014-composition-media.mts'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { PlatformAssetsClient } from '../src/platform-assets.client.ts'
import type { JmSegmentVersionRecord } from '../src/jm/segment-types.ts'
import { distModuleUrl } from './support/sandbox-consumer-fixtures.mts'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
const FFMPEG = process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg'

const { composeSegmentMedia } = (await import(
  distModuleUrl('jm/composition-media.js')
)) as typeof import('../src/jm/composition-media.ts')

type Tone = '440' | '880' | 'silence' | 'mixed'

function renderFile(args: readonly string[]): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-jm014-src-'))
  const output = join(dir, 'clip.mp4')
  try {
    execFileSync(FFMPEG, ['-y', '-v', 'error', ...args, output], { timeout: 30_000 })
    return readFileSync(output)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function clip(
  color: 'red' | 'blue',
  video: number,
  audio: number,
  audioOffset = 0,
  size = '720x1280',
): Buffer {
  const tone = color === 'red' ? 440 : 880
  return renderFile([
    '-itsoffset',
    String(Math.max(0, -audioOffset)),
    '-f',
    'lavfi',
    '-i',
    `color=c=${color}:s=${size}:r=24:d=${video}`,
    '-itsoffset',
    String(Math.max(0, audioOffset)),
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=${tone}:sample_rate=44100:duration=${audio}`,
    '-fps_mode',
    'passthrough',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-c:a',
    'aac',
  ])
}

function goertzel(samples: Float32Array, frequency: number): number {
  const omega = (2 * Math.PI * frequency) / 44100
  const coeff = 2 * Math.cos(omega)
  let s1 = 0
  let s2 = 0
  for (const sample of samples) {
    const s0 = sample + coeff * s1 - s2
    s2 = s1
    s1 = s0
  }
  return s1 * s1 + s2 * s2 - coeff * s1 * s2
}

function toneAt(bytes: Buffer, atSeconds: number): Tone {
  return withTempFile(bytes, (path) => {
    const raw = execFileSync(
      FFMPEG,
      [
        '-v',
        'error',
        '-ss',
        String(atSeconds),
        '-t',
        '0.25',
        '-i',
        path,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '44100',
        '-f',
        'f32le',
        'pipe:1',
      ],
      { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
    )
    assert.ok(raw.byteLength >= 44100 * 0.2 * 4, '静音也必须有足够的解码采样')
    const samples = new Float32Array(Math.floor(raw.byteLength / 4))
    for (let index = 0; index < samples.length; index += 1) samples[index] = raw.readFloatLE(index * 4)
    let energy = 0
    for (const sample of samples) energy += sample * sample
    const rms = Math.sqrt(energy / samples.length)
    if (rms < 0.01) return 'silence'
    const low = goertzel(samples, 440)
    const high = goertzel(samples, 880)
    if (high > low * 1.5) return '880'
    if (low > high * 1.5) return '440'
    return 'mixed'
  })
}

function assertTone(bytes: Buffer, atSeconds: number, expected: Tone): void {
  const actual = toneAt(bytes, atSeconds)
  assert.equal(actual, expected, `${atSeconds}s 音色应为 ${expected}，实际 ${actual}`)
}

function assertJoinedFilm(bytes: Buffer, durationSeconds: number, width = 720, height = 1280): void {
  const timeline = assertComposedClip(bytes, {
    durationSeconds,
    width,
    height,
    colors: [
      { atSeconds: 0.5, color: 'red' },
      { atSeconds: 3.9, color: 'red' },
      { atSeconds: 4, color: 'blue' },
    ],
  })
  assert.equal(timeline.videoStartSeconds, 0)
  assert.equal(timeline.audioStartSeconds, 0)
  assert.equal(timeline.videoDurationSeconds, durationSeconds)
  assert.equal(timeline.frameCount, durationSeconds * 24)
  assertTone(bytes, 4.05, '880')
}

function versionOf(index: number, versionId: string, bytes: Buffer): JmSegmentVersionRecord {
  return {
    id: `jmv_${index}`,
    taskId: 'jmt_join',
    workspaceId: 'ws_scope',
    ownerNamespace: 'ns_scope',
    workbench: 'jm',
    projectId: 'prj_scope',
    segmentIndex: index,
    versionNumber: 1,
    fileName: `第${index + 1}段.mp4`,
    contentType: 'video/mp4',
    byteSize: bytes.length,
    sha256: sha256Of(bytes),
    platformVersionId: versionId,
    holderId: `hold_${index}`,
    uploadId: `upl_${index}`,
    isActive: true,
    createdByUserId: 'user_scope',
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
  }
}

async function serve(
  clips: ReadonlyMap<string, Buffer>,
): Promise<{ origin: string; close(): Promise<void> }> {
  const server = createServer((request, response) => {
    const versionId = request.url?.split('/').pop() ?? ''
    const bytes = clips.get(versionId)
    if (bytes === undefined) {
      response.writeHead(404)
      response.end()
      return
    }
    response.writeHead(200, {
      'content-type': 'video/mp4',
      'content-length': String(bytes.length),
    })
    response.end(bytes)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert.ok(address !== null && typeof address !== 'string')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function platformFor(origin: string, clips: ReadonlyMap<string, Buffer>) {
  const issueReadGrant: PlatformAssetsClient['issueReadGrant'] = async (_caller, versionId, purpose) => {
    assert.equal(purpose, 'transfer')
    assert.ok(clips.has(versionId))
    return {
      grantId: `grant-${versionId}`,
      url: `${origin}/clip/${versionId}`,
      method: 'GET',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      purpose,
      versionId,
    }
  }
  return { issueReadGrant } as PlatformAssetsClient
}

async function composeSources(first: Buffer, second: Buffer) {
  const clips = new Map<string, Buffer>([
    ['av_first', first],
    ['av_second', second],
  ])
  const server = await serve(clips)
  try {
    const composed = await composeSegmentMedia({
      platform: platformFor(server.origin, clips),
      caller: { ownerNamespace: 'ns_scope', actorId: 'user_scope' },
      versions: [versionOf(0, 'av_first', first), versionOf(1, 'av_second', second)],
    })
    return composed
  } finally {
    await server.close()
  }
}

async function composePair(first: Buffer, second: Buffer, secondPictureSeconds: number) {
  const composed = await composeSources(first, second)
  assertJoinedFilm(composed.bytes, 4 + secondPictureSeconds)
  assert.equal(composed.output.durationSeconds, 4 + secondPictureSeconds)
  assert.deepEqual(
    composed.sources.map((source) => source.durationSeconds),
    [4, secondPictureSeconds],
  )
  return composed
}

for (const [first, second, width, height] of [
  ['480x854', '720x1280', 480, 854],
  ['720x1280', '480x854', 720, 1280],
  ['718x1280', '720x1280', 480, 854],
  ['720x480', '480x854', 720, 1280],
] as const) {
  test(`首段 ${first} 与后段 ${second} 合成按首段宽度选档`, async () => {
    const result = await composeSources(clip('red', 4, 4, 0, first), clip('blue', 4, 4, 0, second))
    if (first !== '720x480') assertJoinedFilm(result.bytes, 8, width, height)
    const probe = probeClip(result.bytes)
    assert.deepEqual([probe.width, probe.height], [width, height])
    assert.deepEqual([result.output.width, result.output.height], [width, height])
    assert.deepEqual([probe.frameCount, probe.fps, probe.durationSeconds], [192, 24, 8])
    assert.deepEqual([probe.videoCodec, probe.pixelFormat], ['h264', 'yuv420p'])
    assert.deepEqual([probe.audioCodec, probe.audioSampleRate, probe.audioChannels], ['aac', 44100, 1])
    assertTone(result.bytes, 2, '440')
    assertTone(result.bytes, 4.05, '880')
  })
}

test('画面晚 1.5 秒时，去掉画面前的声音并补静音到切点', async () => {
  const first = clip('red', 4, 4, -1.5)
  assert.equal(probeClip(first).videoStartSeconds, 1.5)
  const { bytes } = await composePair(first, clip('blue', 4, 4), 4)
  assertTone(bytes, 2, '440')
  assertTone(bytes, 2.7, 'silence')
})

test('音轨长于画面时，多余声音不推迟下一段', async () => {
  const first = clip('red', 4, 6)
  assert.equal(probeClip(first).audioDurationSeconds, 6)
  const { bytes } = await composePair(first, clip('blue', 6, 6), 6)
  assertTone(bytes, 3.6, '440')
})

test('首尾音轨短于画面时均补静音', async () => {
  const { bytes } = await composePair(clip('red', 4, 3), clip('blue', 4, 2), 4)
  assertTone(bytes, 0.5, '440')
  assertTone(bytes, 3.5, 'silence')
  assertTone(bytes, 7.5, 'silence')
})

test('晚到的音轨保留开头静音，末尾按画面裁切', async () => {
  const first = clip('red', 4, 4, 1.5)
  assert.ok((probeClip(first).audioStartSeconds ?? 0) > 1.4)
  const { bytes } = await composePair(first, clip('blue', 4, 4), 4)
  assertTone(bytes, 0.5, 'silence')
  assertTone(bytes, 1.7, '440')
  assertTone(bytes, 3.6, '440')
})

test('音轨在画面开始前已经结束时整段静音', async () => {
  const { bytes } = await composePair(clip('red', 4, 1, -1.5), clip('blue', 4, 4), 4)
  assertTone(bytes, 0.2, 'silence')
  assertTone(bytes, 3.6, 'silence')
})
