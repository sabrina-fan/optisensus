import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { cleanupQaLoadEnvironment } from './support/qa-load-cleanup.mts'
import { startQaLoadEnvironment, type QaLoadEnvironment } from './support/qa-load-environment.mts'
import { prepareQaLoadFixtures } from './support/qa-load-fixtures.mts'
import { namespacePrefix } from './support/qa-load-inspect.mts'
import { ensurePreview } from './support/preview-http-flow.mts'

test('预览可重试超时仅重试一次后返回 502，不无限递归', { timeout: 180_000 }, async () => {
  let env: QaLoadEnvironment | undefined
  let cleanupStarted = false
  try {
    env = await startQaLoadEnvironment()
    const fixtures = await prepareQaLoadFixtures(env)
    const video = fixtures.platformQueueVideos[0]!
    // 240s 合成视频探测约 1.9s、转码约 5.9s；4s 截止时间避免探测超时而稳定命中转码超时。
    await env.restartPlatformApi({ executionTimeoutMs: '4000' })
    const request = {
      group: env.groups.ic,
      project: fixtures.projectIc,
      assetId: video.asset.id,
      versionId: video.version.versionId,
    }
    const outcome = await Promise.race([
      ensurePreview(env.ctx, request).then((response) => ({ kind: 'response' as const, response })),
      once(AbortSignal.timeout(20_000), 'abort').then(() => ({ kind: 'timeout' as const })),
    ])
    assert.equal(outcome.kind, 'response', '预览请求未在预期时间内结束，疑似无限重试')
    assert.equal(outcome.response.status, 502, outcome.response.text.slice(0, 300))
    assert.equal((outcome.response.body as { code?: string }).code, 'PREVIEW_TRANSCODE_FAILED')
    const rows = (await env.runtimeDb.executionRows(namespacePrefix(env))).filter(
      (row) => row.assetVersionId === video.version.versionId,
    )
    assert.equal(rows.length, 2, `重试耗尽后应恰好 2 次执行，实际 ${rows.length}`)
    assert.ok(rows.every((row) => row.status === 'failed'))
    assert.ok(rows.every((row) => row.errorCode === 'EXECUTION_TIMEOUT'))
    assert.ok(rows.every((row) => row.errorRetryable === true))
    assert.equal(new Set(rows.map((row) => row.idempotencyKey)).size, 2)
    await env.stopService('businessApi')
    const afterStop = (await env.runtimeDb.executionRows(namespacePrefix(env))).filter(
      (row) => row.assetVersionId === video.version.versionId,
    )
    assert.equal(afterStop.length, 2, '停服后不应继续产生新执行')
    cleanupStarted = true
    const cleanup = await cleanupQaLoadEnvironment(env)
    assert.equal((cleanup.cleanup as { status?: string } | undefined)?.status, 'ok')
  } finally {
    if (env !== undefined && !cleanupStarted) {
      await cleanupQaLoadEnvironment(env).catch(() => undefined)
    }
  }
})
