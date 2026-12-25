import assert from 'node:assert/strict'
import {
  MAX_ATTACHMENT_BYTES,
  MAX_FRAME_ATTACHMENTS,
  frameAttachmentLabel,
  frameAttachmentMarker,
  framePointSavedSeconds,
  genericAttachmentDimensions,
  parseFrameAttachments,
  parseFrameMarker,
  scaledDimensions,
  screenshotDimensions,
} from '../../src/frame-attachments.ts'
import type { MediaTime } from '../../src/mp-003-contract.ts'

function attachmentFixture() {
  const point: MediaTime = { pts: 12498, timeBaseNumerator: 1, timeBaseDenominator: 300000 }
  const base = {
    versionId: 'av_1',
    fileName: 'clip.mp4',
    requestPoint: point,
    sourceWidth: 1920,
    sourceHeight: 1080,
  }
  const current = {
    sequence: 1,
    seconds: '0.042',
    versionId: 'av_1',
    contentType: 'image/jpeg',
    byteSize: 5605,
    width: 1280,
    height: 720,
  }
  const history = {
    sequence: 1,
    seconds: '0.5',
    versionId: 'av_1',
    contentType: 'image/png',
    byteSize: 1200,
    width: 1920,
    height: 1080,
    marker: frameAttachmentMarker(1, '0.500', 'av_1'),
  }
  return { base, current, history }
}

function assertDimensionsAndMarkers(): void {
  assert.deepEqual(screenshotDimensions(1920, 1080), { width: 1280, height: 720 })
  assert.deepEqual(screenshotDimensions(1080, 1920), { width: 720, height: 1280 })
  assert.deepEqual(screenshotDimensions(800, 600), { width: 800, height: 600 })
  assert.deepEqual(scaledDimensions(1001, 777, 500), { width: 500, height: 388 })
  assert.deepEqual(genericAttachmentDimensions(3000, 1000), { width: 1920, height: 640 })
  assert.equal(
    framePointSavedSeconds({ pts: 12498, timeBaseNumerator: 1, timeBaseDenominator: 300000 }),
    '0.042',
  )
  assert.equal(
    framePointSavedSeconds({ pts: 12501, timeBaseNumerator: 1, timeBaseDenominator: 300000 }),
    '0.042',
  )
  assert.equal(frameAttachmentLabel('0.042', 'clip.mp4'), '0.04s · clip.mp4')
  assert.equal(frameAttachmentLabel('2.995', 'clip.mp4'), '3.00s · clip.mp4')
  const marker = frameAttachmentMarker(1, '0.042', 'av_1')
  assert.equal(marker, '[cy-frame seq=1 seconds=0.042 version=av_1]')
  assert.deepEqual(parseFrameMarker(marker), { sequence: 1, savedSeconds: '0.042', versionId: 'av_1' })
  assert.equal(parseFrameMarker('[cy-frame seq=1 seconds=10800.001 version=av_1]'), undefined)
}

function assertValidAttachmentsParsed(): void {
  const { base, current, history } = attachmentFixture()
  const single = parseFrameAttachments([current], base)
  assert.equal(single.ok, true)
  if (single.ok) {
    assert.equal(single.attachments.length, 1)
    assert.equal(single.attachments[0]!.savedSeconds, '0.042')
    assert.equal(single.attachments[0]!.marker, frameAttachmentMarker(1, '0.042', 'av_1'))
    assert.equal(single.attachments[0]!.label, '0.04s · clip.mp4')
  }
  const withHistory = parseFrameAttachments(
    [history, { ...current, sequence: 2, marker: frameAttachmentMarker(2, '0.042', 'av_1') }],
    base,
  )
  assert.equal(withHistory.ok, true)
  if (withHistory.ok) assert.equal(withHistory.attachments.length, 2)
}

function assertInvalidAttachmentsRejected(): void {
  const { base, current, history } = attachmentFixture()
  const reject = (entries: unknown[]): string => {
    const result = parseFrameAttachments(entries, base)
    assert.equal(result.ok, false)
    return result.ok ? '' : result.code
  }
  assert.equal(reject([]), 'INVALID_ATTACHMENTS')
  assert.equal(
    reject(
      Array.from({ length: MAX_FRAME_ATTACHMENTS + 1 }, (_, index) => ({ ...current, sequence: index + 1 })),
    ),
    'ATTACHMENT_LIMIT',
  )
  assert.equal(
    reject([
      { ...current, sequence: 1 },
      { ...current, sequence: 1 },
    ]),
    'DUPLICATE_SEQUENCE',
  )
  assert.equal(reject([{ ...current, sequence: 2 }]), 'DUPLICATE_SEQUENCE')
  assert.equal(reject([{ ...current, versionId: 'av_2' }]), 'INVALID_VERSION')
  assert.equal(reject([{ ...current, versionId: 'bad id' }]), 'INVALID_VERSION')
  assert.equal(reject([{ ...current, seconds: '10800.001' }]), 'SECONDS_OUT_OF_RANGE')
  assert.equal(reject([{ ...current, width: 9000, height: 9000 }]), 'TOO_MANY_PIXELS')
  assert.equal(reject([{ ...current, byteSize: MAX_ATTACHMENT_BYTES + 1 }]), 'ATTACHMENT_SIZE_INVALID')
  assert.equal(reject([{ ...current, byteSize: 0 }]), 'ATTACHMENT_SIZE_INVALID')
  assert.equal(
    reject([{ ...current, marker: '[cy-frame seq=1 seconds=0.043 version=av_1]' }]),
    'INVALID_MARKER',
  )
  assert.equal(reject([{ ...current, width: 1920, height: 1080 }]), 'SCREENSHOT_DIMENSIONS_INVALID')
  assert.equal(reject([{ ...current, seconds: '0.043' }]), 'SCREENSHOT_SECONDS_MISMATCH')
  assert.equal(reject([{ ...current, contentType: 'image/png' }]), 'STATIC_TYPE_UNSUPPORTED')
  assert.equal(
    reject([
      { ...history, contentType: 'image/gif' },
      { ...current, sequence: 2 },
    ]),
    'STATIC_TYPE_UNSUPPORTED',
  )
  assert.equal(reject([{ ...current, extra: true }]), 'INVALID_ATTACHMENTS')
}

export function assertAttachmentPolicy(): void {
  assertDimensionsAndMarkers()
  assertValidAttachmentsParsed()
  assertInvalidAttachmentsRejected()
}
