import assert from 'node:assert/strict'
import type { StudioScenario, UploadedVideo } from './frame-studio-http-harness.mts'
import {
  centerPixel,
  codeOf,
  configure,
  eventsOf,
  get,
  harness,
  outputOf,
  post,
  previewJson,
  runExactJob,
  sha256Hex,
  usage,
  waitForStudioExpiry,
} from './frame-studio-http-helpers.mts'

type PreviewContext = {
  readonly sc: StudioScenario
  readonly uploaded: UploadedVideo
  readonly jobId0: string
  readonly jobId1: string
  readonly output0: Record<string, unknown>
  readonly output1: Record<string, unknown>
  readonly token0: string
}

async function setupPreviewContext(): Promise<PreviewContext> {
  const sc = await harness().scenario('preview')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const job0 = await runExactJob(sc, uploaded, 'preview-frame-0', 0, 12498)
  const jobId0 = String(job0.jobId)
  assert.equal(job0.status, 'succeeded', JSON.stringify(job0))
  const job1 = await runExactJob(sc, uploaded, 'preview-frame-1', 1, 12501)
  const jobId1 = String(job1.jobId)
  assert.equal(job1.status, 'succeeded', JSON.stringify(job1))
  const output0 = outputOf(job0)
  const output1 = outputOf(job1)
  assert.equal((output0.verification as Record<string, unknown>).sourceVersionId, uploaded.version.versionId)

  const issued = await previewJson(sc, jobId0, 'preview-links')
  const link0 = issued.link as Record<string, unknown>
  assert.equal(issued.status, 'ok')
  assert.ok(!JSON.stringify(issued).includes('http'))
  assert.equal(link0.jobId, jobId0)
  assert.equal(link0.assetVersionId, uploaded.version.versionId)
  assert.equal(link0.outputObjectVersion, output0.objectVersion)
  assert.equal(link0.reexecuted, false)
  const ttlMs = Date.parse(String(link0.expiresAt)) - Date.parse(String(link0.issuedAt))
  assert.ok(ttlMs > 0 && ttlMs <= 60_000, `TTL 超限: ${ttlMs}`)
  assert.ok(ttlMs <= 2_000, `测试 TTL 应为配置值: ${ttlMs}`)
  const token0 = String(link0.token)
  return { sc, uploaded, jobId0, jobId1, output0, output1, token0 }
}

async function assertPreviewRangeAndInvalidTokens(ctx: PreviewContext): Promise<void> {
  const { sc, jobId0, jobId1, output0, token0 } = ctx
  const range = await harness().rawGet(sc, `${harness().jobPath(sc)}/${jobId0}/preview/${token0}`, {
    Range: 'bytes=0-99',
  })
  assert.equal(range.status, 206, range.bytes.toString('utf8').slice(0, 200))
  assert.equal(range.contentType, 'image/jpeg')
  assert.equal(range.bytes.length, 100)
  assert.equal(range.headers.get('content-range'), `bytes 0-99/${String(output0.byteSize)}`)
  assert.equal(range.headers.get('accept-ranges'), 'bytes')
  assert.equal(range.headers.get('cache-control'), 'no-store')
  assert.equal(range.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(range.headers.get('referrer-policy'), 'no-referrer')
  assert.match(
    String(range.headers.get('content-disposition')),
    new RegExp(`inline; filename="frame-${jobId0}.jpg"`),
  )

  const tampered = `${token0.slice(0, -1)}${token0.endsWith('A') ? 'B' : 'A'}`
  const badToken = await harness().rawGet(sc, `${harness().jobPath(sc)}/${jobId0}/preview/${tampered}`)
  assert.equal(badToken.status, 403)
  assert.equal(JSON.parse(badToken.bytes.toString('utf8')).code, 'PREVIEW_LINK_INVALID')
  const noCookie = await harness().rawGet(sc, `${harness().jobPath(sc)}/${jobId0}/preview/${token0}`, {}, '')
  assert.ok(noCookie.status === 401 || noCookie.status === 403, String(noCookie.status))
  const wrongJob = await harness().rawGet(sc, `${harness().jobPath(sc)}/${jobId1}/preview/${token0}`)
  assert.equal(wrongJob.status, 403)
  assert.equal(JSON.parse(wrongJob.bytes.toString('utf8')).code, 'PREVIEW_LINK_INVALID')
  const other = await harness().scenario('preview-other')
  const crossProject = await harness().rawGet(other, `${harness().jobPath(sc)}/${jobId0}/preview/${token0}`)
  assert.ok(crossProject.status === 403 || crossProject.status === 404, String(crossProject.status))
  assert.ok(!crossProject.bytes.includes(Buffer.from([0xff, 0xd8, 0xff])))
}

async function refreshAndExpirePreview(ctx: PreviewContext): Promise<number> {
  const { sc, uploaded, jobId0, token0, output0 } = ctx
  const executionsBeforeRefresh = harness().platform.executions.size
  const summaryBefore = await usage().summary(sc)
  const jobBefore = (await get(sc, `${harness().jobPath(sc)}/${jobId0}`)).body as {
    job: Record<string, unknown>
  }
  const eventsBefore = await eventsOf(sc, jobId0)
  const countEvents = (events: { type: string }[], type: string): number =>
    events.filter((event) => event.type === type).length
  const refreshed = await previewJson(sc, jobId0, 'preview-links/refresh')
  const linkR = refreshed.link as Record<string, unknown>
  assert.notEqual(linkR.token, token0)
  assert.equal(linkR.reexecuted, false)
  assert.equal(linkR.assetVersionId, uploaded.version.versionId)
  assert.equal(linkR.outputObjectVersion, output0.objectVersion)
  assert.equal(harness().platform.executions.size, executionsBeforeRefresh)
  const refreshedBytes = await harness().rawGet(
    sc,
    `${harness().jobPath(sc)}/${jobId0}/preview/${String(linkR.token)}`,
  )
  assert.equal(refreshedBytes.status, 200)
  assert.equal(sha256Hex(refreshedBytes.bytes), output0.sha256)
  const eventsAfterRefresh = await eventsOf(sc, jobId0)
  const issuedEvents = eventsAfterRefresh.filter((event) => event.type === 'frame.preview_link_issued')
  assert.equal(issuedEvents.length, 1)
  assert.equal(issuedEvents[0]!.payload.reexecuted, false)
  const refreshedEvents = eventsAfterRefresh.filter((event) => event.type === 'frame.preview_link_refreshed')
  assert.equal(refreshedEvents.length, 1)
  assert.equal(refreshedEvents[0]!.payload.reexecuted, false)
  assert.equal(refreshedEvents[0]!.payload.outputObjectVersion, output0.objectVersion)
  assert.equal(refreshedEvents[0]!.payload.assetVersionId, uploaded.version.versionId)
  for (const type of ['frame.output_verified', 'frame.output_registered', 'task.budget_settled']) {
    assert.equal(countEvents(eventsAfterRefresh, type), countEvents(eventsBefore, type), type)
  }
  const jobAfter = (await get(sc, `${harness().jobPath(sc)}/${jobId0}`)).body as {
    job: Record<string, unknown>
  }
  assert.equal((jobAfter.job.output as Record<string, unknown>).objectVersion, output0.objectVersion)
  assert.equal(
    ((jobAfter.job.output as Record<string, unknown>).verification as Record<string, unknown>).sha256,
    output0.sha256,
  )
  assert.deepEqual(jobAfter.job.reconciliation, jobBefore.job.reconciliation)
  const summaryAfter = await usage().summary(sc)
  assert.equal(summaryAfter.ledgerEntries.length, summaryBefore.ledgerEntries.length)
  assert.deepEqual(
    summaryAfter.reservations.map((entry) => entry.status),
    summaryBefore.reservations.map((entry) => entry.status),
  )

  assert.equal(Date.parse(String(linkR.expiresAt)) - Date.parse(String(linkR.issuedAt)), 2_000)
  await waitForStudioExpiry(String(linkR.expiresAt))
  const expired = await harness().rawGet(
    sc,
    `${harness().jobPath(sc)}/${jobId0}/preview/${String(linkR.token)}`,
  )
  assert.equal(expired.status, 410)
  assert.equal(JSON.parse(expired.bytes.toString('utf8')).code, 'PREVIEW_LINK_EXPIRED')
  return executionsBeforeRefresh
}

async function reissueAndRevokePreview(ctx: PreviewContext): Promise<string> {
  const { sc, jobId0, output0 } = ctx
  const again = await previewJson(sc, jobId0, 'preview-links')
  const link2 = again.link as Record<string, unknown>
  const live = await harness().rawGet(sc, `${harness().jobPath(sc)}/${jobId0}/preview/${String(link2.token)}`)
  assert.equal(live.status, 200)
  assert.equal(sha256Hex(live.bytes), output0.sha256)
  const revoked = await previewJson(sc, jobId0, 'preview-revoke')
  assert.equal(revoked.revoked, true)
  assert.equal(typeof revoked.revokedAt, 'string')
  const afterRevoke = await harness().rawGet(
    sc,
    `${harness().jobPath(sc)}/${jobId0}/preview/${String(link2.token)}`,
  )
  assert.equal(afterRevoke.status, 410)
  assert.equal(JSON.parse(afterRevoke.bytes.toString('utf8')).code, 'PREVIEW_LINK_REVOKED')
  const issueAfterRevoke = await post(sc, `${harness().jobPath(sc)}/${jobId0}/preview-links`)
  assert.equal(issueAfterRevoke.status, 410, issueAfterRevoke.text)
  assert.equal(codeOf(issueAfterRevoke), 'PREVIEW_LINK_REVOKED')
  const refreshAfterRevoke = await post(sc, `${harness().jobPath(sc)}/${jobId0}/preview-links/refresh`)
  assert.equal(refreshAfterRevoke.status, 410)
  assert.equal(codeOf(refreshAfterRevoke), 'PREVIEW_LINK_REVOKED')
  const revokeAgain = await previewJson(sc, jobId0, 'preview-revoke')
  assert.equal(revokeAgain.revoked, true)
  assert.equal(revokeAgain.revokedAt, revoked.revokedAt)
  const revokeEvents = (await eventsOf(sc, jobId0)).filter((event) => event.type === 'frame.preview_revoked')
  assert.equal(revokeEvents.length, 1)
  return String(link2.token)
}

async function assertHistoryPreviewIsolation(
  ctx: PreviewContext,
  link2Token: string,
  executionsBeforeRefresh: number,
): Promise<void> {
  const { sc, uploaded, jobId1, output1 } = ctx
  const link1Response = await post(sc, `${harness().jobPath(sc)}/${jobId1}/preview-links`)
  assert.equal(link1Response.status, 200, link1Response.text)
  const link1 = (link1Response.body as { link: Record<string, unknown> }).link
  const preview1 = await harness().rawGet(
    sc,
    `${harness().jobPath(sc)}/${jobId1}/preview/${String(link1.token)}`,
  )
  assert.equal(preview1.status, 200)
  assert.equal(sha256Hex(preview1.bytes), output1.sha256)
  const pixel1 = await centerPixel(preview1.bytes)
  assert.ok(pixel1[1]! > 200 && pixel1[0]! < 60, `历史帧1应保持绿色: ${pixel1.join(',')}`)
  assert.equal((output1.verification as Record<string, unknown>).sourceVersionId, uploaded.version.versionId)
  const crossToken = await harness().rawGet(sc, `${harness().jobPath(sc)}/${jobId1}/preview/${link2Token}`)
  assert.equal(crossToken.status, 403)
  assert.equal(harness().platform.executions.size, executionsBeforeRefresh)
  assert.equal(
    [...harness().platform.executions.values()].filter(
      (entry) => entry.assetVersionId === uploaded.version.versionId,
    ).length,
    2,
  )
}

export async function runPreviewHttpFlow(): Promise<void> {
  const ctx = await setupPreviewContext()
  await assertPreviewRangeAndInvalidTokens(ctx)
  const executionsBeforeRefresh = await refreshAndExpirePreview(ctx)
  const link2Token = await reissueAndRevokePreview(ctx)
  await assertHistoryPreviewIsolation(ctx, link2Token, executionsBeforeRefresh)
}
