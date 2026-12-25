import assert from 'node:assert/strict'
import { loadImage } from '@napi-rs/canvas'
import type {
  PopostManifest,
  PopostManifestScene,
  PopostRenderView,
  SeededMedia,
} from './popost-http-flow.mts'
import { manifestOf } from './popost-http-flow.mts'
import {
  extractAudioWavBytes,
  fileBytes,
  probeMaxVolumeBytes,
  probeMediaBytes,
  sha256Hex,
} from './popost-fixtures.mts'

export type ZipMap = Map<string, Buffer>

async function assertZipMedia(entries: ZipMap): Promise<void> {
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
  assert.ok(probeMaxVolumeBytes(wav, 0.05, 0.55) > -25, '上传配音窗口应可听见')
  assert.ok(probeMaxVolumeBytes(wav, 0.86, 0.1) < -45, '上传配音与自动旁白之间应静音')
  assert.ok(probeMaxVolumeBytes(wav, 1.05, 0.25) > -25, '自动旁白窗口应可听见')
  assert.ok(probeMaxVolumeBytes(wav, 2.45, 0.06) < -45, '成片尾部应静音')
}

function assertAssetProbes(entries: ZipMap): void {
  const voice0 = probeMediaBytes(fileBytes(entries, 'project/assets/voice-0.wav'), 'wav')
  assert.ok(Math.abs(voice0.durationSeconds - 0.8) < 0.03, `voice-0 时长 ${voice0.durationSeconds}`)
  const audio0 = voice0.streams.find((stream) => stream.codec_type === 'audio')
  assert.equal(audio0?.codec_name, 'pcm_s16le')
  assert.equal(audio0?.sample_rate, '44100')
  assert.equal(audio0?.channels, 1)
  const voice1 = probeMediaBytes(fileBytes(entries, 'project/assets/voice-1.wav'), 'wav')
  assert.ok(Math.abs(voice1.durationSeconds - 1.8 / 1.3) < 0.05, `voice-1 时长 ${voice1.durationSeconds}`)
  const visual = fileBytes(entries, 'project/assets/visual-0.jpg')
  assert.deepEqual([...visual.subarray(0, 3)], [0xff, 0xd8, 0xff])
}

async function assertImages(entries: ZipMap): Promise<void> {
  for (const name of ['p1.png', 'p2.png']) {
    const bytes = fileBytes(entries, name)
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const image = await loadImage(bytes)
    assert.ok(image.width > 0 && image.height > 0)
    assert.equal(image.height, 540)
  }
  const visual = await loadImage(fileBytes(entries, 'project/assets/visual-0.jpg'))
  assert.equal(visual.width, 180)
  assert.equal(visual.height, 320)
}

function assertVideoJson(entries: ZipMap): void {
  const videoJson = JSON.parse(fileBytes(entries, 'project/video.json').toString('utf8')) as {
    version: number
    canvas: Record<string, unknown>
    materials: { id: string; file: string; kind: string }[]
    segments: Record<string, unknown>[]
    tracks: Record<string, unknown>[]
  }
  assert.equal(videoJson.version, 1)
  assert.deepEqual(videoJson.canvas, { width: 180, height: 320, fps: 30 })
  const material = (id: string) => videoJson.materials.find((item) => item.id === id)
  assert.deepEqual(material('voice-0'), {
    id: 'voice-0',
    file: 'assets/voice-0.wav',
    kind: 'audio',
  })
  assert.deepEqual(material('voice-1'), {
    id: 'voice-1',
    file: 'assets/voice-1.wav',
    kind: 'audio',
  })
  assert.deepEqual(material('visual-0'), {
    id: 'visual-0',
    file: 'assets/visual-0.jpg',
    kind: 'image',
  })
  assert.equal(videoJson.materials.length, 3)
  assert.deepEqual(videoJson.segments, [
    {
      id: 'p1',
      frames: 30,
      base: {
        material: 'visual-0',
        fit: 'cover',
        overlay: { scene: 'scenes/p1.html' },
        camera: { zoom: 0.045 },
      },
    },
    {
      id: 'p2',
      frames: 46,
      base: { scene: 'scenes/p2.html' },
      in: { transition: 'dissolve', frames: 7 },
    },
  ])
  assert.deepEqual(videoJson.tracks, [
    { id: 'sound-0', type: 'audio', material: 'voice-0', during: { segment: 'p1' } },
    { id: 'sound-1', type: 'audio', material: 'voice-1', during: { segment: 'p2' } },
  ])
}

function assertCanvasJson(entries: ZipMap): void {
  const canvas = JSON.parse(fileBytes(entries, 'project/canvas.json').toString('utf8')) as {
    version: number
    format: string
    voice: Record<string, unknown>
    scenes: Record<string, unknown>[]
    files: Record<string, unknown>[]
  }
  assert.equal(canvas.version, 1)
  assert.equal(canvas.format, 'video')
  assert.deepEqual(canvas.voice, {
    enabled: true,
    voice: 'authorized-voice-a',
    profileKey: 'synthesis-default',
    parameters: { style: 'calm' },
  })
  assert.equal(canvas.scenes.length, 2)
  for (const scene of canvas.scenes) {
    assert.ok(!('visualVersionId' in scene))
    assert.ok(!('audioVersionId' in scene))
  }
  assert.deepEqual(canvas.files, [{ visual: 'visual-0.jpg', audio: 'voice-0.wav' }, {}])
}

function assertHtml(entries: ZipMap): void {
  const p1 = fileBytes(entries, 'project/scenes/p1.html').toString('utf8')
  assert.ok(p1.includes('开场'))
  assert.ok(p1.includes('第一镜上传配音'))
  assert.ok(p1.includes('Noto Sans CJK SC'))
  const p2 = fileBytes(entries, 'project/scenes/p2.html').toString('utf8')
  assert.ok(p2.includes('收束'))
  assert.ok(p2.includes('第二镜自动旁白'))
  for (const name of entries.keys()) {
    assert.ok(!name.startsWith('/') && !name.includes('..'))
    assert.ok(!name.includes('exports/') && !name.split('/').some((part) => part.startsWith('.')))
  }
}

export async function assertMixZip(entries: ZipMap): Promise<void> {
  await assertZipMedia(entries)
  assertAssetProbes(entries)
  await assertImages(entries)
  assertVideoJson(entries)
  assertCanvasJson(entries)
  assertHtml(entries)
}

function assertManifestHeader(manifest: PopostManifest, render: PopostRenderView): void {
  assert.equal(manifest.format, 'optisensus.popost-export@1')
  assert.equal(manifest.version, 1)
  assert.equal(manifest.app, 'infinite-canvas')
  assert.equal(manifest.kind, 'render')
  assert.equal(manifest.engine, 'self')
  assert.deepEqual(manifest.template, { id: 'popost-scenes', version: 1 })
  assert.equal(manifest.snapshotDigest, render.snapshotDigest)
  assert.equal(manifest.planDigest, render.planDigest)
  assert.equal(manifest.name, '混合旁白工程')
  assert.equal(manifest.frames, 76)
  assert.equal(manifest.width, 180)
  assert.equal(manifest.height, 320)
  assert.equal(manifest.fps, 30)
  assert.ok(Math.abs(manifest.durationSeconds - 76 / 30) < 0.002)
}

function assertFirstScene(first: PopostManifestScene, media: SeededMedia): void {
  assert.equal(first.id, 'p1')
  assert.equal(first.heading, '开场')
  assert.equal(first.body, '第一镜上传配音')
  assert.equal(first.frames, 30)
  assert.ok(Math.abs(first.seconds - 1) < 0.002)
  assert.equal(first.voiceSource, 'uploaded')
  assert.equal(first.audio?.source, 'uploaded')
  assert.equal(first.audio?.sourceVersionId, media.uploadedAudioVersionId)
  assert.equal(first.audio?.file, 'assets/voice-0.wav')
  assert.equal(first.audio?.rate, 1)
  assert.ok(Math.abs(Number(first.audio?.spokenSeconds) - 0.8) < 0.05)
  assert.equal(first.visual?.versionId, media.visualVersionId)
  assert.equal(first.visual?.kind, 'image')
  assert.equal(first.visual?.file, 'assets/visual-0.jpg')
}

function assertSecondScene(second: PopostManifestScene, media: SeededMedia): void {
  assert.equal(second.id, 'p2')
  assert.equal(second.heading, '收束')
  assert.equal(second.frames, 46)
  assert.ok(Math.abs(second.seconds - 46 / 30) < 0.002)
  assert.equal(second.voiceSource, 'synthesized')
  assert.equal(second.audio?.source, 'synthesized')
  assert.equal(second.audio?.sourceVersionId, media.synthVersionId)
  assert.equal(second.audio?.rate, 1.3)
  assert.equal(second.audio?.text, '收束。第二镜自动旁白')
  assert.equal(second.audio?.voice, 'authorized-voice-a')
  assert.equal(second.audio?.profileKey, 'synthesis-default')
  assert.deepEqual(second.audio?.parameters, { style: 'calm' })
  assert.equal(typeof second.audio?.synthesisId, 'string')
  assert.equal(second.visual, null)
}

function assertManifestFonts(manifest: PopostManifest): void {
  for (const scene of manifest.scenes) {
    assert.equal(scene.font.requested, 'Noto Sans CJK SC')
    assert.equal(scene.font.approved, true)
    assert.equal(scene.font.license, 'OFL-1.1')
    assert.ok(scene.font.rendered.length > 0)
  }
  assert.equal(manifest.fonts.length, 2)
}

function assertManifestVersions(manifest: PopostManifest): void {
  assert.equal(manifest.versions.sandbox, 'optisensus-render-sandbox@1')
  assert.ok(manifest.versions.ffmpeg.length > 0)
  assert.ok(manifest.versions.ffprobe.length > 0)
  assert.ok(manifest.versions.chromium.length > 0)
  assert.equal(manifest.versions.template, 'popost-scenes@1')
  assert.equal(manifest.versions.node, process.version)
}

function assertManifestLicense(manifest: PopostManifest): void {
  assert.equal(manifest.tool.internalUseOnly, false)
  assert.equal(manifest.license.approved, true)
  assert.equal(manifest.license.internalOnly, false)
}

function assertManifestSandbox(manifest: PopostManifest): void {
  assert.equal(manifest.sandbox?.runtime?.scratchCleaned, true)
  assert.equal(manifest.sandbox?.runtime?.stageCleaned, true)
  assert.equal(manifest.sandbox?.runtime?.originalUnchanged, true)
  assert.deepEqual(manifest.sandbox?.runtime?.networkBlocked, [])
}

function assertManifestChecks(manifest: PopostManifest): void {
  assert.ok(Object.values(manifest.checks ?? {}).every((value) => value === true))
  for (const key of ['license', 'fonts', 'scenes', 'frames', 'duration', 'audio', 'versions', 'sandbox']) {
    assert.equal(manifest.checks?.[key], true, `缺少检查项 ${key}`)
  }
}

function assertManifestStatus(manifest: PopostManifest): void {
  assertManifestFonts(manifest)
  assertManifestVersions(manifest)
  assertManifestLicense(manifest)
  assertManifestSandbox(manifest)
  assertManifestChecks(manifest)
}

export function assertMixManifest(render: PopostRenderView, media: SeededMedia): void {
  const manifest = manifestOf(render)
  assertManifestHeader(manifest, render)
  const [first, second] = manifest.scenes
  assert.ok(first && second)
  assertFirstScene(first, media)
  assertSecondScene(second, media)
  assertManifestStatus(manifest)
}

export function assertManifestOutput(render: PopostRenderView, entries: ZipMap): void {
  const manifest = manifestOf(render)
  const output = manifest.output as {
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
  assert.equal(output.kind, 'video')
  const movie = fileBytes(entries, 'movie.mp4')
  assert.equal(output.movie.fileName, 'movie.mp4')
  assert.equal(output.movie.sha256, sha256Hex(movie))
  assert.equal(output.movie.bytes, movie.length)
  assert.equal(output.movie.width, 180)
  assert.equal(output.movie.height, 320)
  assert.equal(output.movie.fps, 30)
  assert.equal(output.movie.frames, 76)
  assert.ok(Math.abs(output.movie.durationSeconds - 76 / 30) < 0.002)
  assert.deepEqual(output.movie.audio, { codec: 'aac', sampleRate: 48000, channels: 2 })
  assert.deepEqual(
    output.pages.map((page) => page.id),
    ['p1', 'p2'],
  )
  for (const page of output.pages) {
    const bytes = fileBytes(entries, page.fileName)
    assert.equal(page.sha256, sha256Hex(bytes))
    assert.equal(page.bytes, bytes.length)
  }
}
