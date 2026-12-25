import assert from 'node:assert/strict'
import {
  extractAudioWavBytes,
  fileBytes,
  probeMaxVolumeBytes,
  probeMediaBytes,
  readZipEntries,
  sha256Hex,
} from '../../../api/test/support/popost-fixtures.mts'
import { INTERNAL_LICENSE_NOTICE, SELF_LICENSE_NOTICE } from '../../../api/src/popost/license.ts'

export type VerifyExportExpected = {
  readonly name: string
  readonly engine: 'self' | 'internal-popost'
  readonly narrationText: string
  readonly sceneNarration: string | null
  readonly uploadedVersionId: string
  readonly visualVersionId: string
  readonly synthVersionId: string
}

type ManifestScene = {
  id: string
  heading: string
  body: string
  narration: string | null
  frames: number
  seconds: number
  voiceSource: string
  audio: { source?: string; sourceVersionId?: string; text?: string; rate?: number; file?: string } | null
  visual: { versionId?: string; kind?: string; file?: string } | null
  font: {
    requested: string
    rendered: string[]
    approved: boolean
    matched: boolean
    fallback: boolean
    license: string
  }
}

export type ExportManifest = {
  format: string
  version: number
  app: string
  kind: string
  engine: string
  name: string
  frames: number
  durationSeconds: number
  width: number
  height: number
  fps: number
  snapshotDigest: string
  planDigest: string
  template: { id: string; version: number }
  scenes: ManifestScene[]
  fonts: ManifestScene['font'][]
  versions: {
    engine: string
    engineVersion: string
    template: string
    sandbox: string
    ffmpeg: string
    ffprobe: string
    chromium: string
    node: string
  }
  tool: { compatibility: string; implementation: string; licenseNotice: string; internalUseOnly: boolean }
  license: {
    approved: boolean
    internalOnly: boolean
    basis: string
    approvedVersion?: string
    licenseNotice: string
  }
  sandbox: {
    runtime: {
      scratchCleaned: boolean
      stageCleaned: boolean
      originalUnchanged: boolean
      networkBlocked: string[]
    }
  }
  checks: Record<string, boolean>
  output: {
    kind: string
    movie: {
      fileName: string
      sha256: string
      bytes: number
      width: number
      height: number
      fps: number
      frames: number
      durationSeconds: number
      audio: { codec: string; sampleRate: number; channels: number }
    }
    pages: { id: string; fileName: string; sha256: string; bytes: number }[]
  }
}

const EXPECTED_ENTRIES = [
  'manifest.json',
  'movie.mp4',
  'p1.png',
  'p2.png',
  'project/assets/visual-0.jpg',
  'project/assets/voice-0.wav',
  'project/assets/voice-1.wav',
  'project/canvas.json',
  'project/scenes/p1.html',
  'project/scenes/p2.html',
  'project/video.json',
]

function assertEntryNames(entries: Map<string, Buffer>): void {
  const names = [...entries.keys()].sort()
  assert.deepEqual(names, EXPECTED_ENTRIES)
  for (const name of names) {
    assert.ok(!name.startsWith('/') && !name.includes('..'))
  }
}

function assertMovie(entries: Map<string, Buffer>): void {
  const movie = fileBytes(entries, 'movie.mp4')
  const probe = probeMediaBytes(movie, 'mp4')
  assert.ok(Math.abs(probe.durationSeconds - 76 / 30) < 0.1, `movie 时长 ${probe.durationSeconds}`)
  const video = probe.streams.find((stream) => stream.codec_type === 'video')
  const audio = probe.streams.find((stream) => stream.codec_type === 'audio')
  assert.equal(video?.codec_name, 'h264')
  assert.equal(video?.width, 180)
  assert.equal(video?.height, 320)
  assert.equal(video?.pix_fmt, 'yuv420p')
  assert.equal(video?.avg_frame_rate, '30/1')
  assert.equal(video?.nb_read_frames, '76')
  assert.equal(audio?.codec_name, 'aac')
  assert.equal(audio?.sample_rate, '48000')
  assert.equal(audio?.channels, 2)
  const wav = extractAudioWavBytes(movie)
  assert.ok(probeMaxVolumeBytes(wav, 0.05, 0.55) > -25, '上传配音原音轨窗口应可听见')
  assert.ok(probeMaxVolumeBytes(wav, 0.86, 0.1) < -45, '上传配音与合成旁白之间应静音')
  assert.ok(probeMaxVolumeBytes(wav, 1.05, 0.25) > -25, '仅合成旁白的镜头窗口应可听见')
  assert.ok(probeMaxVolumeBytes(wav, 2.45, 0.06) < -45, '成片尾部应静音')
}

function assertAssets(entries: Map<string, Buffer>): void {
  const voice0 = probeMediaBytes(fileBytes(entries, 'project/assets/voice-0.wav'), 'wav')
  assert.ok(Math.abs(voice0.durationSeconds - 0.8) < 0.03, `voice-0 时长 ${voice0.durationSeconds}`)
  const voice1 = probeMediaBytes(fileBytes(entries, 'project/assets/voice-1.wav'), 'wav')
  assert.ok(Math.abs(voice1.durationSeconds - 1.8 / 1.3) < 0.05, `voice-1 时长 ${voice1.durationSeconds}`)
  const visual = fileBytes(entries, 'project/assets/visual-0.jpg')
  assert.deepEqual([...visual.subarray(0, 3)], [0xff, 0xd8, 0xff])
  for (const name of ['p1.png', 'p2.png']) {
    const bytes = fileBytes(entries, name)
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  }
}

function assertProjectJson(entries: Map<string, Buffer>, sceneNarration: string | null): void {
  const video = JSON.parse(fileBytes(entries, 'project/video.json').toString('utf8')) as {
    version: number
    canvas: Record<string, unknown>
    materials: { id: string; file: string; kind: string }[]
    segments: { id: string; frames: number; base: Record<string, unknown> }[]
    tracks: Record<string, unknown>[]
  }
  assert.equal(video.version, 1)
  assert.deepEqual(video.canvas, { width: 180, height: 320, fps: 30 })
  assert.deepEqual(
    video.materials.map((item) => `${item.id}:${item.file}:${item.kind}`),
    [
      'voice-0:assets/voice-0.wav:audio',
      'visual-0:assets/visual-0.jpg:image',
      'voice-1:assets/voice-1.wav:audio',
    ],
  )
  assert.deepEqual(
    video.segments.map((segment) => [segment.id, segment.frames]),
    [
      ['p1', 30],
      ['p2', 46],
    ],
  )
  assert.deepEqual(
    video.tracks.map((track) => track['id']),
    ['sound-0', 'sound-1'],
  )
  const canvas = JSON.parse(fileBytes(entries, 'project/canvas.json').toString('utf8')) as {
    version: number
    format: string
    scenes: { heading: string; body: string; narration: string | null }[]
    files: Record<string, unknown>[]
  }
  assert.equal(canvas.version, 1)
  assert.equal(canvas.format, 'video')
  assert.equal(canvas.scenes[1]?.narration, sceneNarration)
  assert.deepEqual(canvas.files, [{ visual: 'visual-0.jpg', audio: 'voice-0.wav' }, {}])
}

function assertHtml(entries: Map<string, Buffer>): void {
  const p1 = fileBytes(entries, 'project/scenes/p1.html').toString('utf8')
  assert.ok(p1.includes('开场') && p1.includes('第一镜上传配音') && p1.includes('Noto Sans CJK SC'))
  const p2 = fileBytes(entries, 'project/scenes/p2.html').toString('utf8')
  assert.ok(p2.includes('收束') && p2.includes('第二镜自动旁白') && p2.includes('Noto Sans CJK SC'))
}

function assertManifestHeader(manifest: ExportManifest, expected: VerifyExportExpected): void {
  assert.equal(manifest.format, 'optisensus.popost-export@1')
  assert.equal(manifest.version, 1)
  assert.equal(manifest.app, 'infinite-canvas')
  assert.equal(manifest.kind, 'render')
  assert.equal(manifest.engine, expected.engine)
  assert.equal(manifest.name, expected.name)
  assert.deepEqual(manifest.template, { id: 'popost-scenes', version: 1 })
  assert.equal(manifest.frames, 76)
  assert.equal(manifest.width, 180)
  assert.equal(manifest.height, 320)
  assert.equal(manifest.fps, 30)
  assert.ok(Math.abs(manifest.durationSeconds - 76 / 30) < 0.002)
  assert.equal(manifest.scenes.length, 2)
}

function assertUploadedScene(manifest: ExportManifest, expected: VerifyExportExpected): void {
  const first = manifest.scenes[0]!
  assert.equal(first.heading, '开场')
  assert.equal(first.body, '第一镜上传配音')
  assert.equal(first.frames, 30)
  assert.equal(first.voiceSource, 'uploaded')
  assert.equal(first.audio?.source, 'uploaded')
  assert.equal(first.audio?.sourceVersionId, expected.uploadedVersionId)
  assert.equal(first.audio?.rate, 1)
  assert.equal(first.visual?.versionId, expected.visualVersionId)
  assert.equal(first.visual?.file, 'assets/visual-0.jpg')
}

function assertSynthesizedScene(manifest: ExportManifest, expected: VerifyExportExpected): void {
  const second = manifest.scenes[1]!
  assert.equal(second.heading, '收束')
  assert.equal(second.narration, expected.sceneNarration)
  assert.equal(second.frames, 46)
  assert.ok(Math.abs(second.seconds - 46 / 30) < 0.002)
  assert.equal(second.voiceSource, 'synthesized')
  assert.equal(second.audio?.source, 'synthesized')
  assert.equal(second.audio?.sourceVersionId, expected.synthVersionId)
  assert.equal(second.audio?.text, expected.narrationText)
  assert.equal(second.visual, null)
}

function assertSceneFonts(manifest: ExportManifest): void {
  for (const scene of manifest.scenes) {
    assert.equal(scene.font.requested, 'Noto Sans CJK SC')
    assert.equal(scene.font.approved, true)
    assert.ok(scene.font.matched || scene.font.fallback, '字体校验应命中请求字体或获批的 CJK 回退')
    if (scene.font.fallback) assert.equal(scene.font.matched, false)
    assert.equal(scene.font.license, 'OFL-1.1')
    assert.ok(scene.font.rendered.length > 0)
  }
  assert.equal(manifest.fonts.length, 2)
}

function assertManifestScenes(manifest: ExportManifest, expected: VerifyExportExpected): void {
  assertManifestHeader(manifest, expected)
  assertUploadedScene(manifest, expected)
  assertSynthesizedScene(manifest, expected)
  assertSceneFonts(manifest)
}

function assertManifestMeta(manifest: ExportManifest, expected: VerifyExportExpected): void {
  assert.equal(manifest.versions.engine, expected.engine)
  assert.equal(manifest.versions.template, 'popost-scenes@1')
  assert.equal(manifest.versions.sandbox, 'optisensus-render-sandbox@1')
  assert.equal(manifest.versions.node, process.version)
  assert.ok(manifest.versions.ffmpeg.length > 0 && manifest.versions.chromium.length > 0)
  assert.equal(manifest.sandbox.runtime.scratchCleaned, true)
  assert.equal(manifest.sandbox.runtime.stageCleaned, true)
  assert.equal(manifest.sandbox.runtime.originalUnchanged, true)
  assert.deepEqual(manifest.sandbox.runtime.networkBlocked, [])
  for (const key of ['license', 'fonts', 'scenes', 'frames', 'duration', 'audio', 'versions', 'sandbox']) {
    assert.equal(manifest.checks[key], true, `缺少检查项 ${key}`)
  }
  assert.equal(manifest.license.approved, true)
  if (expected.engine === 'self') {
    assert.equal(manifest.tool.internalUseOnly, false)
    assert.equal(manifest.tool.licenseNotice, SELF_LICENSE_NOTICE)
    assert.equal(manifest.license.internalOnly, false)
    assert.equal(manifest.versions.engineVersion, '1.0.0')
  } else {
    assert.equal(manifest.tool.internalUseOnly, true)
    assert.equal(manifest.tool.licenseNotice, INTERNAL_LICENSE_NOTICE)
    assert.equal(manifest.license.internalOnly, true)
    assert.match(manifest.license.basis, /单组织/u)
    assert.equal(manifest.versions.engineVersion, '4.6.28-compatible')
  }
}

function assertManifestOutput(manifest: ExportManifest, entries: Map<string, Buffer>): void {
  const movie = fileBytes(entries, 'movie.mp4')
  assert.equal(manifest.output.kind, 'video')
  assert.equal(manifest.output.movie.fileName, 'movie.mp4')
  assert.equal(manifest.output.movie.sha256, sha256Hex(movie))
  assert.equal(manifest.output.movie.bytes, movie.length)
  assert.equal(manifest.output.movie.frames, 76)
  assert.deepEqual(manifest.output.movie.audio, { codec: 'aac', sampleRate: 48000, channels: 2 })
  assert.deepEqual(
    manifest.output.pages.map((page) => page.id),
    ['p1', 'p2'],
  )
  for (const page of manifest.output.pages) {
    const bytes = fileBytes(entries, page.fileName)
    assert.equal(page.sha256, sha256Hex(bytes))
    assert.equal(page.bytes, bytes.length)
  }
}

export function verifyVideoExport(bytes: Buffer, expected: VerifyExportExpected): ExportManifest {
  const entries = readZipEntries(bytes)
  assertEntryNames(entries)
  const manifest = JSON.parse(
    fileBytes(entries, 'manifest.json').toString('utf8'),
  ) as unknown as ExportManifest
  assertManifestScenes(manifest, expected)
  assertManifestMeta(manifest, expected)
  assertManifestOutput(manifest, entries)
  assertMovie(entries)
  assertAssets(entries)
  assertProjectJson(entries, expected.sceneNarration)
  assertHtml(entries)
  return manifest
}
