import assert from 'node:assert/strict'
import { MAX_ATTACHMENT_PIXELS, parseImageInfo } from '../../src/frame-image-info.ts'
import {
  expectedScreenshotForProbe,
  parseOutputMediaTime,
  sourceObjectMatches,
  verifyFrameOutput,
  type OutputVerificationInput,
} from '../../src/frame-output-verification.ts'
import { sha256Hex } from '../../src/mp-003-contract.ts'
import { jpegBytes, pngBytes } from './frame-studio-policy-fixtures.mts'

function baseVerificationInput(bytes: Buffer, digest: string): OutputVerificationInput {
  return {
    taskExecutionId: 'exe_1',
    executionId: 'exe_1',
    taskSourceVersionId: 'av_1',
    taskSourceObjectVersion: 'av_1',
    taskSourceSha256: 'a'.repeat(64),
    taskSourceByteSize: 75_507,
    attemptExpiresAtMs: 200_000,
    authorizationState: 'active',
    nowMs: 100_000,
    mapping: {
      version: 'm1',
      timeBaseNumerator: 1,
      timeBaseDenominator: 300000,
      frameIndex: 0,
      frameStartPts: 0,
      frameEndPts: 12500,
    },
    output: {
      objectVersion: 'ov_1',
      sourceObjectVersion: 'av_1',
      byteSize: bytes.length,
      sha256: digest,
      contentType: 'image/jpeg',
      width: 1280,
      height: 720,
      actual: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 300000 },
    },
    outputObject: {
      versionId: 'ov_1',
      status: 'ready',
      sha256: digest,
      byteSize: bytes.length,
      contentType: 'image/jpeg',
    },
    bytes,
    decoded: parseImageInfo(bytes),
    expectedScreenshot: { width: 1280, height: 720 },
    maxWriteBytes: 8 * 1024 * 1024,
  }
}

function assertVerificationSuccess(base: OutputVerificationInput, digest: string): void {
  const valid = verifyFrameOutput(base)
  assert.equal(valid.ok, true)
  if (valid.ok) {
    assert.deepEqual(valid.actual, { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 300000 })
    assert.equal(valid.info.width, 1280)
    assert.equal(valid.sha256, digest)
  }
}

function withOutput(base: OutputVerificationInput, output: Record<string, unknown>): OutputVerificationInput {
  return {
    ...base,
    output: { ...(base.output as Record<string, unknown>), ...output },
  }
}

function codeOf(input: OutputVerificationInput): string {
  const result = verifyFrameOutput(input)
  assert.equal(result.ok, false)
  return result.ok ? '' : result.code
}

function assertAttemptAndOutputFailures(base: OutputVerificationInput): void {
  assert.equal(codeOf({ ...base, executionId: 'exe_2' }), 'ATTEMPT_MISMATCH')
  assert.equal(codeOf({ ...base, attemptExpired: true }), 'ATTEMPT_EXPIRED')
  assert.equal(codeOf({ ...base, authorizationState: 'revoked' }), 'ATTEMPT_EXPIRED')
  assert.equal(codeOf({ ...base, attemptExpiresAtMs: 100_000 }), 'ATTEMPT_EXPIRED')
  assert.equal(codeOf(withOutput(base, { objectVersion: '' })), 'OUTPUT_MISSING')
  assert.equal(codeOf(withOutput(base, { sourceObjectVersion: 'av_other' })), 'WRONG_SOURCE')
  assert.equal(codeOf(withOutput(base, { byteSize: 9 * 1024 * 1024 })), 'OUTPUT_OVERSIZE')
  assert.equal(codeOf(withOutput(base, { byteSize: 0 })), 'SIZE_MISMATCH')
  assert.equal(codeOf(withOutput(base, { sha256: 'zz' })), 'DIGEST_MISMATCH')
  assert.equal(codeOf(withOutput(base, { contentType: 'image/png' })), 'FORMAT_INVALID')
  assert.equal(codeOf(withOutput(base, { width: 0 })), 'DIMENSIONS_MISMATCH')
  const withoutActual = { ...(base.output as Record<string, unknown>) }
  delete withoutActual.actual
  assert.equal(codeOf({ ...base, output: withoutActual }), 'ACTUAL_PTS_UNPROVEN')
  assert.equal(
    codeOf(withOutput(base, { actual: { pts: 12500, timeBaseNumerator: 1, timeBaseDenominator: 300000 } })),
    'WRONG_FRAME',
  )
  assert.equal(
    codeOf(withOutput(base, { actual: { pts: 1, timeBaseNumerator: 1, timeBaseDenominator: 300000 } })),
    'WRONG_FRAME',
  )
}

function assertOutputObjectFailures(base: OutputVerificationInput): void {
  assert.equal(codeOf({ ...base, outputObject: undefined }), 'EVIDENCE_MISSING')
  assert.equal(
    codeOf({ ...base, outputObject: { ...base.outputObject!, versionId: 'ov_2' } }),
    'WRONG_SOURCE',
  )
  assert.equal(
    codeOf({ ...base, outputObject: { ...base.outputObject!, status: 'pending' } }),
    'EVIDENCE_MISSING',
  )
  assert.equal(
    codeOf({ ...base, outputObject: { ...base.outputObject!, sha256: 'b'.repeat(64) } }),
    'DIGEST_MISMATCH',
  )
  assert.equal(codeOf({ ...base, outputObject: { ...base.outputObject!, byteSize: 1 } }), 'SIZE_MISMATCH')
  assert.equal(
    codeOf({ ...base, outputObject: { ...base.outputObject!, contentType: 'image/png' } }),
    'FORMAT_INVALID',
  )
}

function assertEvidenceAndDecodeFailures(base: OutputVerificationInput): void {
  const bytes = jpegBytes(1280, 720)
  assert.equal(codeOf({ ...base, bytes: undefined }), 'EVIDENCE_MISSING')
  assert.equal(codeOf({ ...base, bytes: Buffer.from('x') }), 'SIZE_MISMATCH')
  assert.equal(codeOf({ ...base, bytes: Buffer.alloc(bytes.length) }), 'DIGEST_MISMATCH')
  assert.equal(codeOf({ ...base, decoded: undefined }), 'EVIDENCE_MISSING')
  assert.equal(codeOf({ ...base, decoded: { ok: false, code: 'TOO_MANY_PIXELS' } }), 'TOO_MANY_PIXELS')
  assert.equal(codeOf({ ...base, decoded: { ok: false, code: 'UNDECODABLE' } }), 'OUTPUT_UNDECODABLE')
  const png = parseImageInfo(pngBytes(1280, 720))
  assert.equal(codeOf({ ...base, decoded: png }), 'FORMAT_INVALID')
  const small = parseImageInfo(jpegBytes(640, 360))
  assert.equal(codeOf({ ...base, decoded: small }), 'DIMENSIONS_MISMATCH')
  assert.equal(codeOf({ ...base, expectedScreenshot: { width: 640, height: 360 } }), 'DIMENSIONS_MISMATCH')
}

function assertOutputBoundaryHelpers(): void {
  assert.equal(MAX_ATTACHMENT_PIXELS, 24_000_000)
  assert.deepEqual(parseOutputMediaTime({ pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 300000 }), {
    pts: 0,
    timeBaseNumerator: 1,
    timeBaseDenominator: 300000,
  })
  const signed = { pts: -1, timeBaseNumerator: 1, timeBaseDenominator: 1 }
  assert.equal(parseOutputMediaTime(signed), undefined)
  assert.deepEqual(parseOutputMediaTime(signed, -1), signed)
  for (const pts of [-1.5, Number.MIN_SAFE_INTEGER - 1, NaN, '-1']) {
    assert.equal(parseOutputMediaTime({ ...signed, pts }), undefined)
  }
  assert.equal(parseOutputMediaTime({ ...signed, timeBaseDenominator: 0 }), undefined)
  assert.deepEqual(expectedScreenshotForProbe({ width: 1080, height: 1920, rotation: 90 }), {
    width: 720,
    height: 1280,
  })
  assert.deepEqual(expectedScreenshotForProbe({ width: 1920, height: 1080, rotation: 180 }), {
    width: 1280,
    height: 720,
  })
  assert.equal(
    sourceObjectMatches(
      { sourceObjectVersion: 'av_1', sourceSha256: 'a'.repeat(64), sourceByteSize: 75_507 },
      { sourceObjectVersion: 'av_1' },
      { platformVersionId: 'av_1', sha256: 'a'.repeat(64), byteSize: 75_507 },
    ),
    true,
  )
  assert.equal(
    sourceObjectMatches(
      { sourceObjectVersion: 'av_1', sourceSha256: 'b'.repeat(64), sourceByteSize: 75_507 },
      { sourceObjectVersion: 'av_1' },
      { platformVersionId: 'av_1', sha256: 'a'.repeat(64), byteSize: 75_507 },
    ),
    false,
  )
}

export function assertOutputVerificationPolicy(): void {
  const bytes = jpegBytes(1280, 720)
  const digest = sha256Hex(bytes)
  const base = baseVerificationInput(bytes, digest)
  assertVerificationSuccess(base, digest)
  const actual = { pts: -1, timeBaseNumerator: 1, timeBaseDenominator: 1 }
  assert.equal(codeOf(withOutput(base, { actual })), 'ACTUAL_PTS_UNPROVEN')
  const signed = verifyFrameOutput({
    ...withOutput(base, { actual, frameInterval: { index: 0, firstPts: -1, endPts: 0 } }),
    mapping: { ...base.mapping, sourceFirstPts: -300000, frameStartPts: -300000, frameEndPts: 0 },
  })
  assert.ok(signed.ok)
  assert.deepEqual(signed.actual, actual)
  assertAttemptAndOutputFailures(base)
  assertOutputObjectFailures(base)
  assertEvidenceAndDecodeFailures(base)
  assertOutputBoundaryHelpers()
}
