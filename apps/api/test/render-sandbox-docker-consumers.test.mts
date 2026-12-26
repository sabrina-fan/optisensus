import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { syntheticClip } from './support/jm-014-composition-media.mts'
import { requireDockerConfig, sandboxContainers } from './support/render-sandbox-docker-support.mts'
import {
  consumerSoundPlan,
  distModuleUrl,
  sha256Hex,
  type ConsumerSoundPlan,
} from './support/sandbox-consumer-fixtures.mts'
import { syntheticExternalAudio, syntheticNarratedVideo } from './support/sound-http-fixtures.mts'

const dockerEnabled = process.env.OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER === '1'
const dockerOptions = { skip: !dockerEnabled, timeout: 300_000 }

type SoundPlan = ConsumerSoundPlan
type SoundService = {
  render(input: {
    plan: SoundPlan
    sourceBytes: Buffer
    externalBytes: ReadonlyMap<string, Buffer>
  }): Promise<{
    outputBytes: Buffer
    result: {
      mix: unknown
      verification: { ok: boolean }
      output: { video: { width: number; height: number; frameCount: number } }
    }
  }>
  verifyStored(input: {
    plan: SoundPlan
    timeline: SoundPlan['timeline']
    mix: unknown
    outputBytes: Buffer
  }): Promise<{ verification: { ok: boolean } }>
  decodeOutputAudio(bytes: Buffer): Promise<Float32Array>
}
type ReferenceApi = {
  processReferenceMedia: (input: Record<string, unknown>) => Promise<{
    bytes: Buffer
    audio: boolean | null
    width: number
    height: number
    version: string
    trim: { start: number; duration: number } | null
  }>
}
type ReviewApi = {
  validateDecodableClip: (bytes: Buffer) => Promise<void>
  decodePcm: (
    bytes: Buffer,
    options: { kind: 'clip' | 'voice'; maxSeconds?: number },
  ) => Promise<Float32Array>
}
type ComposedResult = {
  bytes: Buffer
  sha256: string
  output: {
    durationSeconds: number
    width: number
    height: number
    fps: number
    frameCount: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  sources: unknown[]
}
type CompositionApi = {
  composeSegmentMedia: (input: {
    platform: unknown
    caller: { ownerNamespace: string; actorId: string }
    versions: unknown[]
  }) => Promise<ComposedResult>
}

async function assertSoundService(service: SoundService): Promise<void> {
  const sourceBytes = syntheticNarratedVideo()
  const externalBytes = syntheticExternalAudio()
  const plan: SoundPlan = consumerSoundPlan(externalBytes)
  const rendered = await service.render({
    plan,
    sourceBytes,
    externalBytes: new Map([['act-0-1', externalBytes]]),
  })
  assert.ok(rendered.outputBytes.length > 1000)
  assert.equal(rendered.result.verification.ok, true)
  assert.equal(rendered.result.output.video.width, 320)
  assert.equal(rendered.result.output.video.height, 180)
  assert.equal(rendered.result.output.video.frameCount, 60)
  const verified = await service.verifyStored({
    plan,
    timeline: plan.timeline,
    mix: rendered.result.mix,
    outputBytes: rendered.outputBytes,
  })
  assert.equal(verified.verification.ok, true)
  const pcm = await service.decodeOutputAudio(rendered.outputBytes)
  assert.ok(pcm.length > 100_000, `应解码出约 2 秒立体声 PCM，实际 ${pcm.length}`)
}

test('容器沙箱：SoundMediaService 混音、存证校验与输出音轨解码', dockerOptions, async () => {
  const config = requireDockerConfig()
  assert.equal(config.driver, 'docker')
  const { SoundMediaService } = (await import(distModuleUrl('sound-media.service.js'))) as {
    SoundMediaService: new () => SoundService
  }
  await assertSoundService(new SoundMediaService())
  assert.deepEqual(sandboxContainers(config), [])
})

async function assertReferenceVideo(api: ReferenceApi, red: Buffer, blue: Buffer): Promise<void> {
  const person = await api.processReferenceMedia({
    role: 'person',
    contentType: 'video/mp4',
    fileName: 'person.mp4',
    bytes: red,
    crop: null,
    trim: { start: 0, duration: 2 },
  })
  assert.equal(person.version, 'head-motion-v2-min-pixels')
  assert.equal(person.audio, false)
  assert.equal(person.trim?.duration, 2)
  assert.ok(person.bytes.length > 1000)
  const product = await api.processReferenceMedia({
    role: 'product',
    contentType: 'video/mp4',
    fileName: 'product.mp4',
    bytes: blue,
    crop: { x: 0, y: 0, width: 360, height: 640 },
    trim: { start: 0, duration: 2 },
  })
  assert.equal(product.version, 'video-crop-v1')
  assert.equal(product.width, 360)
  assert.equal(product.height, 640)
  assert.equal(product.audio, true)
  assert.ok(product.bytes.length > 1000)
}

async function assertReviewDecode(api: ReviewApi, red: Buffer): Promise<void> {
  await api.validateDecodableClip(red)
  await assert.rejects(
    api.validateDecodableClip(Buffer.from('not-a-video')),
    (error: unknown) => (error as { code?: string }).code === 'JM_SEGMENT_MEDIA_INVALID',
  )
  const clipPcm = await api.decodePcm(red, { kind: 'clip', maxSeconds: 1 })
  const voicePcm = await api.decodePcm(red, { kind: 'voice', maxSeconds: 0.5 })
  assert.ok(clipPcm.length > 12_000, `片段解码样本数 ${clipPcm.length}`)
  assert.ok(voicePcm.length > 5_000, `音色解码样本数 ${voicePcm.length}`)
}

type ClipServer = { origin: string; hits: string[] }

async function startClipServer(
  t: { after(fn: () => Promise<void> | void): void },
  clips: readonly Buffer[],
): Promise<ClipServer> {
  const hits: string[] = []
  const server = createServer((request, response) => {
    const path = request.url ?? ''
    hits.push(path)
    const bytes = clips[path.endsWith('/1') ? 1 : 0]!
    response.writeHead(200, {
      'content-type': 'video/mp4',
      'content-length': String(bytes.length),
    })
    response.end(bytes)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object')
  return { origin: `http://127.0.0.1:${address.port}`, hits }
}

function versionRecord(index: number, bytes: Buffer): Record<string, unknown> {
  return {
    id: `jmv_${index}`,
    taskId: 'jmt_task',
    workspaceId: 'ws_scope',
    ownerNamespace: 'ns_scope',
    workbench: 'jm',
    projectId: 'prj_scope',
    segmentIndex: index,
    versionNumber: 1,
    fileName: `clip-${index}.mp4`,
    contentType: 'video/mp4',
    byteSize: bytes.length,
    sha256: sha256Hex(bytes),
    platformVersionId: `av_${index}`,
    holderId: `hold-${index}`,
    uploadId: `upl_${index}`,
    isActive: true,
    createdByUserId: 'user_scope',
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
  }
}

function platformFor(origin: string): unknown {
  return {
    issueReadGrant: async (_caller: unknown, versionId: string, purpose: string) => {
      const index = versionId === 'av_1' ? 1 : 0
      return {
        grantId: `grant-${index}`,
        url: `${origin}/clip/${index}`,
        method: 'GET',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        purpose,
        versionId,
      }
    },
  }
}

async function assertComposition(
  t: { after(fn: () => Promise<void> | void): void },
  api: CompositionApi,
  clips: readonly Buffer[],
): Promise<void> {
  const server = await startClipServer(t, clips)
  const versions = clips.map((bytes, index) => versionRecord(index, bytes))
  const composed = await api.composeSegmentMedia({
    platform: platformFor(server.origin),
    caller: { ownerNamespace: 'ns_scope', actorId: 'user_scope' },
    versions,
  })
  assert.equal(server.hits.length, 2)
  assert.equal(composed.sources.length, 2)
  assert.equal(composed.sha256, sha256Hex(composed.bytes))
  assert.ok(composed.bytes.length > 10_000)
  assert.equal(composed.output.width, 720)
  assert.equal(composed.output.height, 1280)
  assert.equal(composed.output.fps, 24)
  assert.ok(Math.abs(composed.output.frameCount - 192) <= 2)
  assert.ok(Math.abs(composed.output.durationSeconds - 8) <= 0.3)
  assert.equal(composed.output.videoCodec, 'h264')
  assert.equal(composed.output.pixelFormat, 'yuv420p')
  assert.equal(composed.output.audioCodec, 'aac')
  assert.equal(composed.output.audioChannels, 1)
  assert.equal(composed.output.audioSampleRate, 44100)
}

test('容器沙箱：JM 参考媒体视频裁切、语音解码与最终合成', dockerOptions, async (t) => {
  const config = requireDockerConfig()
  assert.equal(config.driver, 'docker')
  const reference = (await import(distModuleUrl('jm/reference-media.js'))) as ReferenceApi
  const review = (await import(distModuleUrl('jm/review-media.js'))) as ReviewApi
  const composition = (await import(distModuleUrl('jm/composition-media.js'))) as CompositionApi
  const red = syntheticClip({ color: 'red', seconds: 4 })
  const blue = syntheticClip({ color: 'blue', seconds: 4 })
  await assertReferenceVideo(reference, red, blue)
  await assertReviewDecode(review, red)
  await assertComposition(t, composition, [red, blue])
  assert.deepEqual(sandboxContainers(config), [])
})
