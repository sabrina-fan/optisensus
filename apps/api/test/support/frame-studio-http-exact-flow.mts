import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import type { StudioScenario, UploadedVideo } from './frame-studio-http-harness.mts'
import { accountOf } from './usage-http-harness.mts'
import {
  DURATION,
  FEE,
  assetsPath,
  attachmentsOf,
  centerPixel,
  codeOf,
  configure,
  createJob,
  eventsOf,
  get,
  harness,
  jobBody,
  mappingOf,
  outputOf,
  post,
  reservationsOf,
  sha256Hex,
  sourceOf,
  usage,
  waitTerminal,
} from './frame-studio-http-helpers.mts'

async function assertRejectedSourceAndAttachment(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  const versionId = uploaded.version.versionId
  const tampered = await createJob(
    sc,
    jobBody('bad-source-sha', uploaded, 0, 12498, {
      source: sourceOf(uploaded, { sha256: 'f'.repeat(64) }),
    }),
  )
  assert.equal(tampered.status, 409, tampered.text)
  assert.equal(codeOf(tampered), 'SOURCE_NOT_READY')
  const afterBad = await get(sc, harness().jobPath(sc))
  assert.equal(afterBad.status, 200)
  assert.equal((afterBad.body as { jobs: unknown[] }).jobs.length, 0)

  const invalidAttachments = await createJob(
    sc,
    jobBody('bad-attachment', uploaded, 0, 12498, {
      attachments: attachmentsOf(versionId, 0, { width: 1920, height: 1080 }),
    }),
  )
  assert.equal(invalidAttachments.status, 400, invalidAttachments.text)
  assert.equal(codeOf(invalidAttachments), 'INVALID_INPUT')
}

async function createAndInspectJob0(sc: StudioScenario, uploaded: UploadedVideo): Promise<string> {
  const body0 = jobBody('exact-frame-0-12498', uploaded, 0, 12498)
  const created0 = await createJob(sc, body0)
  assert.equal(created0.status, 201, created0.text)
  const job0Created = (created0.body as { job: Record<string, unknown> }).job
  const jobId0 = String(job0Created.jobId)
  assert.equal(job0Created.status, 'ready')
  const intent0 = job0Created.intentContext as Record<string, unknown>
  assert.deepEqual(intent0.requestPoint, { pts: 12498, timeBaseNumerator: 1, timeBaseDenominator: 300000 })
  assert.deepEqual(intent0.mapping, mappingOf(0))
  assert.equal(intent0.attachmentsBefore, 0)
  assert.equal(intent0.attachmentCount, 1)
  const intentAttachments = intent0.attachments as Record<string, unknown>[]
  assert.equal(intentAttachments.length, 1)
  assert.equal(intentAttachments[0]!.savedSeconds, '0.042')
  assert.equal(intentAttachments[0]!.label, '0.04s · frame-studio-synthetic-1920x1080.mp4')
  return jobId0
}

async function verifyJob0Terminal(
  sc: StudioScenario,
  jobId0: string,
  versionId: string,
): Promise<{
  readonly job0: Record<string, unknown>
  readonly output0: Record<string, unknown>
}> {
  const job0 = await waitTerminal(sc, jobId0)
  assert.equal(job0.status, 'succeeded', JSON.stringify(job0))
  assert.equal(job0.progress, 100)
  assert.equal(job0.cancelRequested, false)
  assert.equal(job0.attempts, 1)
  assert.equal((job0.reconciliation as Record<string, unknown>).registration, 'recorded')
  assert.equal((job0.reconciliation as Record<string, unknown>).settlement, 'settled')
  assert.deepEqual((job0.reconciliation as Record<string, unknown>).attachments, {
    before: 0,
    attached: 1,
    total: 1,
    limit: 3,
  })
  const output0 = outputOf(job0)
  const verification0 = output0.verification as Record<string, unknown>
  assert.equal(verification0.verified, true)
  assert.equal(verification0.format, 'jpeg')
  assert.equal(verification0.width, 1280)
  assert.equal(verification0.height, 720)
  assert.equal(verification0.screenshotWidth, 1280)
  assert.equal(verification0.screenshotHeight, 720)
  assert.equal(verification0.savedSeconds, '0.042')
  assert.equal(verification0.qualityPercent, 88)
  assert.equal(verification0.marker, `[cy-frame seq=1 seconds=0.042 version=${versionId}]`)
  assert.deepEqual(verification0.actual, { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 300000 })
  assert.equal(verification0.sha256, output0.sha256)
  assert.equal(verification0.byteSize, output0.byteSize)
  const registration0 = output0.registration as Record<string, unknown>
  assert.equal(registration0.registered, true)
  assert.match(String(registration0.assetId), /^ast_tsk_/u)
  assert.equal(registration0.category, 'image')
  assert.equal(registration0.purpose, 'output')
  assert.equal(registration0.versionNumber, 1)
  assert.equal(registration0.platformVersionId, output0.objectVersion)
  assert.match(String(registration0.fileName), /^frame-0_042s-/u)
  const usageBlock = output0.usage as Record<string, unknown>
  assert.equal(usageBlock.usageId, job0.usageId)
  assert.equal(usageBlock.executionId, job0.executionId)
  return { job0, output0 }
}

async function assertJob0Accounting(
  sc: StudioScenario,
  job0: Record<string, unknown>,
  jobId0: string,
  output0: Record<string, unknown>,
): Promise<void> {
  const uploads0 = harness().platform.uploads.filter((entry) => entry.executionId === job0.executionId)
  assert.equal(uploads0.length, 1)
  assert.equal(uploads0[0]!.versionId, output0.objectVersion)
  const jobsEvents0 = await eventsOf(sc, jobId0)
  assert.ok(jobsEvents0.some((event) => event.type === 'frame.output_verified'))
  assert.ok(jobsEvents0.some((event) => event.type === 'frame.output_registered'))
  assert.ok(!jobsEvents0.some((event) => event.type === 'frame.output_rejected'))
  const terminalEvent0 = jobsEvents0.find((event) => event.type === 'task.terminal')
  assert.ok(terminalEvent0)
  assert.equal(terminalEvent0.payload.status, 'succeeded')

  const summary0 = await usage().summary(sc, `?taskId=${jobId0}`)
  assert.equal(accountOf(summary0, FEE).settledAmount, 360)
  assert.equal(accountOf(summary0, DURATION).settledAmount, 1200)
  assert.equal(summary0.reservations.length, 2)
  assert.ok(summary0.reservations.every((entry) => entry.status === 'settled'))
  const reservations0 = reservationsOf(job0)
  assert.equal(reservations0.find((entry) => entry.unit === FEE)!.settledAmount, 360)
  assert.equal(reservations0.find((entry) => entry.unit === DURATION)!.settledAmount, 1200)
}

async function assertOutputAssetAndHolds(
  sc: StudioScenario,
  output0: Record<string, unknown>,
): Promise<void> {
  const registration0 = output0.registration as Record<string, unknown>
  const assetResponse = await get(sc, `${assetsPath(sc)}/${String(registration0.assetId)}`)
  assert.equal(assetResponse.status, 200, assetResponse.text)
  const assetBody = assetResponse.body as {
    asset: {
      id: string
      name: string
      category: string
      purpose: string
      currentVersion: { versionId: string }
      versions: {
        versionId: string
        sha256: string
        byteSize: number
        contentType: string
        fileName: string
      }[]
      reference: { versionId: string; state: string }
    }
  }
  assert.equal(assetBody.asset.id, registration0.assetId)
  assert.equal(assetBody.asset.category, 'image')
  assert.equal(assetBody.asset.purpose, 'output')
  assert.equal(assetBody.asset.currentVersion.versionId, output0.objectVersion)
  assert.equal(assetBody.asset.versions.length, 1)
  assert.equal(assetBody.asset.versions[0]!.sha256, output0.sha256)
  assert.equal(assetBody.asset.versions[0]!.byteSize, output0.byteSize)
  assert.equal(assetBody.asset.versions[0]!.contentType, 'image/jpeg')
  assert.equal(assetBody.asset.reference.versionId, output0.objectVersion)
  assert.equal(assetBody.asset.reference.state, 'active')
  assert.ok(
    harness()
      .platform.assets.activeHolds(String(output0.objectVersion))
      .includes(String(registration0.libraryHolderId)),
  )
  assert.ok(
    harness()
      .platform.assets.activeHolds(String(output0.objectVersion))
      .includes(String(registration0.referenceHolderId)),
  )
}

async function assertFrame0Preview(
  sc: StudioScenario,
  jobId0: string,
  versionId: string,
  output0: Record<string, unknown>,
): Promise<void> {
  const link0Response = await post(sc, `${harness().jobPath(sc)}/${jobId0}/preview-links`)
  assert.equal(link0Response.status, 200, link0Response.text)
  const link0 = (link0Response.body as { link: Record<string, unknown> }).link
  assert.equal(link0.jobId, jobId0)
  assert.equal(link0.assetVersionId, versionId)
  assert.equal(link0.outputObjectVersion, output0.objectVersion)
  assert.equal(link0.reexecuted, false)
  const preview0 = await harness().rawGet(
    sc,
    `${harness().jobPath(sc)}/${jobId0}/preview/${String(link0.token)}`,
  )
  assert.equal(preview0.status, 200, preview0.bytes.toString('utf8').slice(0, 200))
  assert.equal(preview0.contentType, 'image/jpeg')
  assert.equal(preview0.bytes.length, output0.byteSize)
  assert.equal(sha256Hex(preview0.bytes), output0.sha256)
  const pixel0 = await centerPixel(preview0.bytes)
  assert.ok(pixel0[0]! > 200 && pixel0[1]! < 60 && pixel0[2]! < 60, `帧0应为红色: ${pixel0.join(',')}`)
}

async function assertFrame1OutputAndPreview(
  sc: StudioScenario,
  uploaded: UploadedVideo,
  versionId: string,
  output0: Record<string, unknown>,
): Promise<void> {
  const body1 = jobBody('exact-frame-1-12501', uploaded, 1, 12501)
  const created1 = await createJob(sc, body1)
  assert.equal(created1.status, 201, created1.text)
  const jobId1 = String((created1.body as { job: { jobId: string } }).job.jobId)
  const job1 = await waitTerminal(sc, jobId1)
  assert.equal(job1.status, 'succeeded', JSON.stringify(job1))
  const output1 = outputOf(job1)
  const verification1 = output1.verification as Record<string, unknown>
  assert.equal(verification1.savedSeconds, '0.042')
  assert.deepEqual(verification1.actual, { pts: 12500, timeBaseNumerator: 1, timeBaseDenominator: 300000 })
  assert.notEqual(output1.sha256, output0.sha256)
  assert.notEqual(output1.objectVersion, output0.objectVersion)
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
  assert.ok(pixel1[1]! > 200 && pixel1[0]! < 60 && pixel1[2]! < 60, `帧1应为绿色: ${pixel1.join(',')}`)
  assert.equal(preview1.bytes.length, output1.byteSize)

  const allExecutions = [...harness().platform.executions.values()].filter(
    (entry) => entry.assetVersionId === versionId,
  )
  assert.equal(allExecutions.length, 2)
  assert.equal(harness().platform.uploads.length, 2)
}

async function assertSourceRangeResponses(sc: StudioScenario, versionId: string): Promise<void> {
  const clipBytes = await readFile(harness().clip.path)
  const sourcePath = `${harness().jobPath(sc)}/sources/${versionId}/video`
  const range = await harness().rawGet(sc, sourcePath, { Range: 'bytes=0-127' })
  assert.equal(range.status, 206)
  assert.equal(range.contentType, 'video/mp4')
  assert.equal(range.bytes.length, 128)
  assert.ok(range.bytes.equals(clipBytes.subarray(0, 128)))
  assert.equal(range.headers.get('content-range'), `bytes 0-127/${clipBytes.length}`)
  assert.equal(range.headers.get('accept-ranges'), 'bytes')
  assert.equal(range.headers.get('cache-control'), 'no-store')
  assert.equal(range.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(range.headers.get('referrer-policy'), 'no-referrer')
  const full = await harness().rawGet(sc, sourcePath)
  assert.equal(full.status, 200)
  assert.ok(full.bytes.equals(clipBytes))
  const badRange = await harness().rawGet(sc, sourcePath, { Range: `bytes=${clipBytes.length + 10}-` })
  assert.equal(badRange.status, 416)
  const noCookie = await harness().rawGet(sc, sourcePath, {}, '')
  assert.ok(noCookie.status === 401 || noCookie.status === 403, String(noCookie.status))
  const other = await harness().scenario('exact-other')
  const otherGet = await harness().rawGet(other, sourcePath)
  assert.ok(otherGet.status === 403 || otherGet.status === 404, String(otherGet.status))
  const missingSource = await harness().rawGet(
    sc,
    `${harness().jobPath(sc)}/sources/av_missing_missing/video`,
  )
  assert.equal(missingSource.status, 404)
  assert.equal(JSON.parse(missingSource.bytes.toString('utf8')).code, 'FRAME_SOURCE_NOT_FOUND')
  harness().platform.assets.markPendingDelete(versionId)
  const notReady = await harness().rawGet(sc, sourcePath)
  assert.equal(notReady.status, 409)
  assert.equal(JSON.parse(notReady.bytes.toString('utf8')).code, 'FRAME_SOURCE_NOT_READY')
}

export async function runExactHttpFlow(): Promise<void> {
  const sc = await harness().scenario('exact')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const versionId = uploaded.version.versionId
  assert.ok(versionId.length > 0)
  await assertRejectedSourceAndAttachment(sc, uploaded)
  const jobId0 = await createAndInspectJob0(sc, uploaded)
  const { job0, output0 } = await verifyJob0Terminal(sc, jobId0, versionId)
  await assertJob0Accounting(sc, job0, jobId0, output0)
  await assertOutputAssetAndHolds(sc, output0)
  await assertFrame0Preview(sc, jobId0, versionId, output0)
  await assertFrame1OutputAndPreview(sc, uploaded, versionId, output0)
  await assertSourceRangeResponses(sc, versionId)
}
