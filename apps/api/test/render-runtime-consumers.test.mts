import assert from 'node:assert/strict'
import { chmodSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { copyProject, tempDir } from './support/hypit-fixtures.mts'
import { cleanRuntimeEnv, withRuntimeEnv } from './support/render-runtime-support.mts'
import {
  consumerSoundPlan,
  distModuleUrl,
  type ConsumerSoundPlan,
} from './support/sandbox-consumer-fixtures.mts'

type CodedError = Error & { code?: string; detail?: string }
type SoundMediaServiceType = {
  render(input: Record<string, unknown>): Promise<unknown>
  verifyStored(input: Record<string, unknown>): Promise<unknown>
  decodeOutputAudio(bytes: Buffer): Promise<Float32Array>
}
type ReferenceApi = { processReferenceMedia: (input: Record<string, unknown>) => Promise<unknown> }
type ReviewApi = {
  validateDecodableClip: (bytes: Buffer) => Promise<void>
  decodePcm: (bytes: Buffer, options: Record<string, unknown>) => Promise<unknown>
}
type CompositionApi = { composeSegmentMedia: (input: Record<string, unknown>) => Promise<unknown> }
type HypitBuildResult = {
  ok: boolean
  diagnostic?: { code?: string; detail?: string; message?: string }
}

async function rejectionOf(promise: Promise<unknown>): Promise<CodedError> {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof Error)
    return error as CodedError
  }
  assert.fail('生产环境缺少真实沙箱配置时应拒绝执行')
}

function markerWrapper(dir: string, marker: string): string {
  const script = join(dir, 'host-tool.sh')
  writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\nexit 0\n`, 'utf8')
  chmodSync(script, 0o755)
  return script
}

async function assertSoundClosed(media: SoundMediaServiceType): Promise<void> {
  const plan: ConsumerSoundPlan = consumerSoundPlan()
  const renderError = await rejectionOf(
    media.render({ plan, sourceBytes: Buffer.alloc(4), externalBytes: new Map() }),
  )
  assert.match(renderError.message, /RENDER_SANDBOX_UNAVAILABLE/u)
  const verifyError = await rejectionOf(
    media.verifyStored({
      plan,
      timeline: plan.timeline,
      mix: {} as never,
      outputBytes: Buffer.alloc(4),
    }),
  )
  assert.match(verifyError.message, /RENDER_SANDBOX_UNAVAILABLE/u)
  const decodeError = await rejectionOf(media.decodeOutputAudio(Buffer.alloc(4)))
  assert.match(decodeError.message, /RENDER_SANDBOX_UNAVAILABLE/u)
}

async function assertReferenceClosed(api: ReferenceApi): Promise<void> {
  const error = await rejectionOf(
    api.processReferenceMedia({
      role: 'person',
      contentType: 'video/mp4',
      fileName: 'person.mp4',
      bytes: Buffer.alloc(4),
      crop: null,
      trim: null,
    }),
  )
  assert.equal(error.code, 'JM_REFERENCE_PROCESS_FAILED')
}

async function assertReviewClosed(api: ReviewApi): Promise<void> {
  const invalid = await rejectionOf(api.validateDecodableClip(Buffer.alloc(4)))
  assert.equal(invalid.code, 'JM_SEGMENT_MEDIA_INVALID')
  const pcm = await rejectionOf(api.decodePcm(Buffer.alloc(4), { kind: 'clip' }))
  assert.match(pcm.message, /无法读取生成视频的人声/u)
}

async function assertCompositionClosed(api: CompositionApi): Promise<void> {
  const error = await rejectionOf(
    api.composeSegmentMedia({
      platform: {},
      caller: { ownerNamespace: 'ns', actorId: 'actor' },
      versions: [{ id: 'jmv_1' }],
    }),
  )
  assert.equal(error.code, 'JM_COMPOSITION_FAILED')
}

async function assertHypitClosed(projectDir: string, outputPath: string, wrapper: string): Promise<void> {
  const { buildSvrRun } = (await import(distModuleUrl('hypit/build.js'))) as {
    buildSvrRun: (file: string, options: Record<string, unknown>) => Promise<HypitBuildResult>
  }
  const built = await buildSvrRun(join(projectDir, 'one-clip.svrun'), {
    projectDir,
    outputPath,
    chromiumPath: '/nonexistent/hypit-chromium',
    ffmpegPath: wrapper,
    ffprobePath: wrapper,
    timeoutMs: 10_000,
  })
  assert.equal(built.ok, false)
  assert.equal(built.diagnostic?.code, 'RENDER_FAILED')
  assert.match(built.diagnostic?.detail ?? '', /production-requires-docker/u)
}

test('生产环境未配置真实沙箱时声音、JM 与 Hypit 调用方均拒绝宿主机执行', { timeout: 60_000 }, async (t) => {
  const { SoundMediaService } = (await import(distModuleUrl('sound-media.service.js'))) as {
    SoundMediaService: new () => SoundMediaServiceType
  }
  const reference = (await import(distModuleUrl('jm/reference-media.js'))) as ReferenceApi
  const review = (await import(distModuleUrl('jm/review-media.js'))) as ReviewApi
  const composition = (await import(distModuleUrl('jm/composition-media.js'))) as CompositionApi
  const tmp = await tempDir(t, 'render-fail-closed-')
  const marker = join(tmp, 'host-tool-ran')
  const wrapper = markerWrapper(tmp, marker)
  const projectDir = copyProject(join(tmp, 'project'))
  const outputPath = join(tmp, 'out', 'final.mp4')
  await withRuntimeEnv(
    cleanRuntimeEnv({ NODE_ENV: 'production', OPTISENSUS_RENDER_FFMPEG: wrapper }),
    async () => {
      await assertSoundClosed(new SoundMediaService())
      await assertReferenceClosed(reference)
      await assertReviewClosed(review)
      await assertCompositionClosed(composition)
      await assertHypitClosed(projectDir, outputPath, wrapper)
    },
  )
  assert.equal(existsSync(marker), false, '生产 fail-closed 前不应执行宿主机工具')
  assert.equal(existsSync(outputPath), false)
  assert.deepEqual(
    existsSync(join(tmp, 'out')) ? readdirSync(join(tmp, 'out')) : [],
    [],
    '失败后不应留下暂存文件',
  )
})
