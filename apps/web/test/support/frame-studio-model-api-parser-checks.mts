import assert from 'node:assert/strict'
import {
  parseCompletedUpload,
  parsePreviewLink,
  parseStudioAssets,
  parseStudioEvents,
  parseStudioJob,
  parseStudioReadiness,
  parseStudioUpload,
} from '../../lib/frame-studio-api.ts'
import { resolveProbePoint } from '../../lib/frame-studio-frame-table.ts'
import { secondsToPoint } from '../../lib/frame-studio-rational.ts'
import { PROBE, TB } from './frame-studio-model-fixtures.mts'

function assertUploadAndAssetParsers(): void {
  const upload = parseStudioUpload({
    status: 'ok',
    upload: {
      uploadId: 'upl_1',
      status: 'pending',
      fileName: 'clip.mp4',
      contentType: 'video/mp4',
      byteSize: 10,
      partSizeBytes: 5,
      partCount: 2,
      uploadedParts: [{ partNumber: 1, byteSize: 5, sha256: 'aa' }],
      expiresAt: '2026-01-01T00:00:00.000Z',
    },
  })
  assert.equal(upload?.partCount, 2)
  assert.equal(parseStudioUpload({ status: 'ok', upload: { uploadId: 'u' } }), undefined)
  const assets = parseStudioAssets({
    status: 'ok',
    assets: [
      {
        id: 'ast_1',
        name: 'Clip',
        category: 'video',
        purpose: 'source',
        status: 'active',
        versionCount: 2,
        currentVersion: {
          versionId: 'astv_1',
          fileName: 'clip.mp4',
          sha256: 'ab',
          byteSize: 10,
          contentType: 'video/mp4',
          versionNumber: 2,
        },
      },
    ],
  })
  assert.equal(assets?.[0]?.currentVersion?.versionId, 'astv_1')
  assert.equal(parseStudioAssets({ status: 'ok', assets: [{ id: 'bad' }] }), undefined)
  assert.equal(parseStudioAssets({ status: 'ok', assets: [{ id: 'bad', reading: true }] }), undefined)
}

function assertCompletedUploadParser(): void {
  const completed = parseCompletedUpload({
    status: 'ok',
    asset: {
      id: 'ast_1',
      name: 'Clip',
      category: 'video',
      purpose: 'source',
      status: 'active',
      versionCount: 1,
      currentVersion: null,
    },
    version: {
      versionId: 'astv_2',
      fileName: 'clip.mp4',
      sha256: 'ab',
      byteSize: 10,
      contentType: 'video/mp4',
      versionNumber: 1,
    },
  })
  assert.equal(completed?.version.versionId, 'astv_2')
}

function assertReadinessParser(): void {
  const readiness = parseStudioReadiness({
    status: 'ok',
    readiness: {
      readiness: {
        state: 'failed',
        reason: 'MAPPING_UNKNOWN',
        message: '映射未知，无法确定所选时刻的显示帧',
        upload: { status: 'pending', uploadedPartCount: 1, partCount: 2 },
      },
      source: {
        assetId: 'ast_1',
        versionId: 'astv_1',
        fileName: 'clip.mp4',
        sha256: 'ab',
        byteSize: 10,
        objectVersion: 'v1',
        contentType: 'video/mp4',
      },
      probe: {
        width: 1920,
        height: 1080,
        codedWidth: 1920,
        codedHeight: 1080,
        rotation: 0,
        hasAudio: false,
        videoCodec: 'h264',
        formatName: 'mp4',
        assetVersionId: 'astv_1',
        sourceObjectVersion: 'v1',
        firstPts: 0,
        durationPts: 150_000,
        timeBaseNumerator: 1,
        timeBaseDenominator: 300_000,
        frameRateNumerator: 24,
        frameRateDenominator: 1,
        endConfirmed: true,
      },
      display: {
        displayWidth: 1920,
        displayHeight: 1080,
        rotation: 0,
        screenshotWidth: 1280,
        screenshotHeight: 720,
      },
    },
  })
  assert.equal(readiness?.readiness.reason, 'MAPPING_UNKNOWN')
  assert.equal(readiness?.readiness.upload?.uploadedPartCount, 1)
  assert.equal(readiness?.probe?.durationPts, 150_000)
  assert.equal(readiness?.display?.screenshotWidth, 1280)
  assert.equal(parseStudioReadiness({ status: 'ok', readiness: {} }), undefined)
}

function assertPreviewLinkParser(): void {
  const link = parsePreviewLink({
    status: 'ok',
    link: {
      token: 'tok',
      jobId: 'tsk_1',
      assetVersionId: 'astv_out',
      outputObjectVersion: 'obj_out',
      issuedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-01T00:01:00.000Z',
      ttlSeconds: 60,
      reexecuted: false,
    },
  })
  assert.equal(link?.reexecuted, false)
  assert.equal(
    parsePreviewLink({
      status: 'ok',
      link: {
        token: 'tok',
        jobId: 'tsk_1',
        assetVersionId: 'a',
        outputObjectVersion: 'o',
        issuedAt: 'x',
        expiresAt: 'y',
        ttlSeconds: 2,
        reexecuted: true,
      },
    })?.reexecuted,
    true,
  )
}

function resolveSampleMapping() {
  const low = secondsToPoint('0.04166', TB)
  if (!low.ok) throw new Error('point failed')
  const resolved = resolveProbePoint(PROBE, low.point)
  if (!resolved.ok) throw new Error('resolve failed')
  return resolved
}

function assertStudioEventsParser(): void {
  const events = parseStudioEvents({
    status: 'ok',
    events: [
      { seq: 1, type: 'frame.output_verified', payload: { ok: true }, createdAt: '2026-01-01T00:00:00.000Z' },
    ],
  })
  assert.equal(events?.[0]?.type, 'frame.output_verified')
}

function sampleStudioJobOutput() {
  return {
    format: 'jpeg',
    contentType: 'image/jpeg',
    byteSize: 123,
    sha256: 'out-sha',
    objectVersion: 'obj_out',
    width: 1280,
    height: 720,
    actual: { pts: 12_498, timeBaseNumerator: 1, timeBaseDenominator: 300_000 },
    verification: {
      verified: true,
      format: 'jpeg',
      width: 1280,
      height: 720,
      savedSeconds: '0.042',
      marker: '[cy-frame seq=2 seconds=0.042 version=astv_1]',
    },
    registration: {
      registered: true,
      assetId: 'ast_out',
      versionNumber: 1,
      category: 'video',
      purpose: 'result',
      fileName: 'frame-output.jpg',
    },
    usage: { usageId: 'usg_1', executionId: 'exe_1' },
  }
}

function sampleJobIntentContext(mapping: ReturnType<typeof resolveSampleMapping>['mapping']) {
  return {
    projectRevision: 1,
    requestPoint: { pts: 12_498, timeBaseNumerator: 1, timeBaseDenominator: 300_000 },
    mapping,
    attachments: [{ marker: '[cy-frame seq=2 seconds=0.042 version=astv_1]' }],
  }
}

function sampleStudioJob(mapping: ReturnType<typeof resolveSampleMapping>['mapping']) {
  return {
    status: 'ok',
    replayed: false,
    job: {
      jobId: 'tsk_1',
      intentKey: 'cy-studio-1',
      status: 'succeeded',
      progress: 100,
      executionId: 'exe_1',
      executionStatus: 'succeeded',
      usageId: 'usg_1',
      error: null,
      output: sampleStudioJobOutput(),
      createdAt: '2026-01-01T00:00:00.000Z',
      terminalAt: '2026-01-01T00:00:01.000Z',
      source: { versionId: 'astv_1', fileName: 'clip.mp4' },
      intentContext: sampleJobIntentContext(mapping),
      budget: {
        reservations: [
          {
            reservationId: 'rsv_1',
            model: 'frame-model-v1',
            unit: 'provider_fee_micros',
            status: 'settled',
            estimatedAmount: 300,
            measuredQuantity: 360,
            settledAmount: 360,
            releasedAmount: 0,
            releaseReason: null,
          },
        ],
      },
    },
  }
}

function assertStudioJobParser(mapping: ReturnType<typeof resolveSampleMapping>['mapping']): void {
  const job = parseStudioJob(sampleStudioJob(mapping))
  assert.ok(job)
  assert.equal(job.job.status, 'succeeded')
  assert.ok(job.job.output)
  assert.equal(job.job.output.verification?.verified, true)
  assert.equal(job.job.output.registration?.registered, true)
  assert.equal(job.job.reservations[0]?.settledAmount, 360)
  assert.equal(job.job.intentContext.attachments?.length, 1)
}

export function assertApiParserPolicy(): void {
  assertUploadAndAssetParsers()
  assertCompletedUploadParser()
  assertReadinessParser()
  assertPreviewLinkParser()
  assertStudioEventsParser()
  assertStudioJobParser(resolveSampleMapping().mapping)
}
