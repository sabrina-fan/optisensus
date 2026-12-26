import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import {
  jobOf,
  startDepthHttpFixture,
  type DepthHttpFixture,
  type DepthJobView,
} from './support/depth-http-fixture.mts'
import {
  assertApiError,
  assertDownloadGrants,
  assertDownloadHeaders,
  artifactsOf,
  videoUrl,
  withTimeout,
} from './support/depth-artifact-asserts.mts'
import {
  setDepthArtifactPlatformVersionForTest,
  type DepthArtifactProbeRow,
} from '../../../infrastructure/database/support/depth-artifact-probe.mts'

process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS = '1200'

let fx: DepthHttpFixture

before(async () => {
  fx = await startDepthHttpFixture()
})

after(async () => {
  await fx?.close()
})

async function succeededArtifact(): Promise<{ jobId: string; artifact: DepthArtifactProbeRow }> {
  const canvas = await fx.createCanvas('B3 流式下载')
  const job = jobOf(
    await fx.submit(fx.projectA.id, fx.canvasJob(canvas, { frameCount: 6, frameIntervalMs: 100 })),
    202,
  )
  assert.equal(job.status, 'succeeded')
  const artifact = (await artifactsOf(fx, job.id))[0]!
  return { jobId: job.id, artifact }
}

async function collectGatedStream(
  url: string,
  headers: Record<string, string>,
  job: DepthJobView,
  artifact: DepthArtifactProbeRow,
): Promise<Buffer> {
  const gate = fx.platform.pauseNextRead({ chunkSize: 16 })
  const grantsBefore = fx.platform.readGrants.length
  const responsePromise = fetch(url, { headers })
  await withTimeout(gate.started, '等待上游读授权')
  const response = await withTimeout(responsePromise, '等待下载响应头')
  assert.equal(response.status, 200)
  assertDownloadHeaders(response.headers, job, artifact, { numerator: 1, denominator: 10 })
  const reader = response.body!.getReader()
  const first = await withTimeout(reader.read(), '读取首块')
  assert.equal(first.done, false)
  assert.ok((first.value?.byteLength ?? 0) > 0)
  assert.ok((first.value?.byteLength ?? 0) < artifact.bytes)
  assertDownloadGrants(fx, grantsBefore, artifact)
  gate.release()
  const chunks: Buffer[] = [Buffer.from(first.value!)]
  for (;;) {
    const next = await withTimeout(reader.read(), '读取后续流')
    if (next.done) break
    if (next.value !== undefined) chunks.push(Buffer.from(next.value))
  }
  await withTimeout(gate.finished, '等待上游结束')
  return Buffer.concat(chunks)
}

async function abortDownload(url: string, headers: Record<string, string>): Promise<void> {
  const abortGate = fx.platform.pauseNextRead({ chunkSize: 16 })
  const controller = new AbortController()
  const abortFetch = fetch(url, { headers, signal: controller.signal })
  await withTimeout(abortGate.started, '等待断开场景上游')
  const abortResponse = await withTimeout(abortFetch, '等待断开场景响应头')
  assert.equal(abortResponse.status, 200)
  const abortReader = abortResponse.body!.getReader()
  const partial = await withTimeout(abortReader.read(), '读取断开前首块')
  assert.equal(partial.done, false)
  assert.ok((partial.value?.byteLength ?? 0) > 0)
  controller.abort()
  await abortReader.cancel().catch(() => undefined)
  await withTimeout(abortGate.aborted, '等待上游识别客户端断开')
}

test('下载按平台短时授权流式传输，客户端断开时取消上游流', async () => {
  const { jobId, artifact } = await succeededArtifact()
  const job = jobOf(await fx.getJob(fx.projectA.id, jobId), 200)
  const url = videoUrl(fx, fx.projectA.id, jobId)
  const headers = { cookie: fx.sc.group.account.cookie, accept: 'video/x-msvideo' }

  const full = await collectGatedStream(url, headers, job, artifact)
  assert.equal(full.length, artifact.bytes)
  assert.equal(createHash('sha256').update(full).digest('hex'), artifact.sha256)
  await abortDownload(url, headers)

  const afterAbort = await fx.downloadVideo(fx.projectA.id, jobId)
  assert.equal(afterAbort.status, 200, afterAbort.text)
  assert.equal(createHash('sha256').update(afterAbort.bytes).digest('hex'), artifact.sha256)
})

test('下载上游失败或响应非法时返回稳定错误并释放流', async () => {
  const { jobId, artifact } = await succeededArtifact()
  fx.platform.failNext('read', { status: 403, code: 'GRANT_DENIED', message: '授权不可用' })
  assertApiError(
    await fx.downloadVideo(fx.projectA.id, jobId),
    409,
    'ASSET_VERSION_UNAVAILABLE',
    '素材版本不可用，请重新选择或上传',
  )
  fx.platform.failNext('read', {
    status: 503,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务暂时不可用',
  })
  assertApiError(
    await fx.downloadVideo(fx.projectA.id, jobId),
    503,
    'PLATFORM_UNAVAILABLE',
    '中台服务不可用，请稍后重试',
  )
  for (const mode of ['content-type', 'content-length', 'empty'] as const) {
    fx.platform.corruptNextRead(mode)
    assertApiError(
      await fx.downloadVideo(fx.projectA.id, jobId),
      502,
      'PLATFORM_RESPONSE_INVALID',
      '中台响应异常，请稍后重试',
    )
  }

  fx.platform.corruptNextRead('midstream-drop')
  let truncated = false
  try {
    const failed = await fx.downloadVideo(fx.projectA.id, jobId)
    truncated = failed.status !== 200 || failed.bytes.length < artifact.bytes
  } catch {
    truncated = true
  }
  assert.equal(truncated, true, '上游中途断流不得返回完整成功响应')

  const recovered = await fx.downloadVideo(fx.projectA.id, jobId)
  assert.equal(recovered.status, 200, recovered.text)
  assert.equal(createHash('sha256').update(recovered.bytes).digest('hex'), artifact.sha256)
})

test('跨命名空间对象下载被平台拒绝且不返回数据', async () => {
  const { jobId, artifact } = await succeededArtifact()
  const foreignVersion = fx.platform.seedUnregisteredVersion({
    ownerNamespace: 'foreign-namespace-synthetic',
    bytes: Buffer.from('RIFF....AVI synthetic foreign data'),
    contentType: 'video/x-msvideo',
    fileName: 'foreign-depth.avi',
    retentionClass: 'result',
  })
  await setDepthArtifactPlatformVersionForTest(fx.canvasDb, artifact.id, foreignVersion)
  const grantsBefore = fx.platform.readGrants.length
  const response = await fx.downloadVideo(fx.projectA.id, jobId)
  assertApiError(response, 409, 'ASSET_VERSION_UNAVAILABLE', '素材版本不可用，请重新选择或上传')
  assert.equal(fx.platform.readGrants.length, grantsBefore)
  assert.equal(response.bytes.subarray(0, 4).toString('ascii') === 'RIFF', false)
  assert.ok(!response.text.includes('foreign-namespace-synthetic'))
})
