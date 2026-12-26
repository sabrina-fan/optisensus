import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveApiUploadLimits } from '../src/upload-limits.ts'

test('W7 业务上传限制集中管理并默认维持原可用大小', () => {
  const limits = resolveApiUploadLimits({})
  assert.equal(limits.json, 1024 * 1024)
  assert.equal(limits.libraryBytes, 300_000_000)
  assert.equal(limits.pdfBytes, 150_000_000)
  assert.equal(limits.audioBytes, 100_000_000)
  assert.equal(limits.binaryBytes, 300_000_000)
  assert.equal(limits.archiveBytes, 64 * 1024 * 1024)
  assert.equal(limits.archiveBase64Chars, Math.ceil((64 * 1024 * 1024) / 3) * 4)
  assert.equal(limits.rawBodyConcurrency, 4)
  assert.equal(limits.rawBodyInFlightBytes, 512 * 1024 * 1024)
})

test('W7 业务上传限制可由环境变量调整并拒绝非法或越界值', () => {
  const limits = resolveApiUploadLimits({
    OPTISENSUS_API_JSON_BODY_BYTES: '2048',
    OPTISENSUS_API_LIBRARY_BODY_BYTES: '4096',
    OPTISENSUS_API_PDF_BODY_BYTES: '2048',
    OPTISENSUS_API_AUDIO_BODY_BYTES: '2048',
    OPTISENSUS_API_BINARY_BODY_BYTES: '4096',
    OPTISENSUS_API_UPLOAD_PART_RESPONSE_BYTES: '1024',
    OPTISENSUS_API_RAW_BODY_CONCURRENCY: '2',
    OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES: '8192',
  })
  assert.equal(limits.json, 2048)
  assert.equal(limits.libraryBytes, 4096)
  assert.equal(limits.pdfBytes, 2048)
  assert.equal(limits.audioBytes, 2048)
  assert.equal(limits.binaryBytes, 4096)
  assert.equal(limits.partResponseBytes, 1024)
  assert.equal(limits.rawBodyConcurrency, 2)
  assert.equal(limits.rawBodyInFlightBytes, 8192)
  for (const invalid of ['0', '-1', 'abc', '1024.5', '999999999999999999999']) {
    assert.throws(
      () => resolveApiUploadLimits({ OPTISENSUS_API_JSON_BODY_BYTES: invalid }),
      /OPTISENSUS_API_JSON_BODY_BYTES/u,
    )
    assert.throws(
      () => resolveApiUploadLimits({ OPTISENSUS_API_RAW_BODY_CONCURRENCY: invalid }),
      /OPTISENSUS_API_RAW_BODY_CONCURRENCY/u,
    )
    assert.throws(
      () => resolveApiUploadLimits({ OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES: invalid }),
      /OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES/u,
    )
  }
  assert.throws(
    () => resolveApiUploadLimits({ OPTISENSUS_API_PDF_BODY_BYTES: String(2 * 1024 * 1024 * 1024) }),
    /OPTISENSUS_API_PDF_BODY_BYTES/u,
  )
})
