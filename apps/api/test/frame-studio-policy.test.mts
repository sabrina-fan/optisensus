import assert from 'node:assert/strict'
import { test } from 'node:test'
import { issuePreviewToken, previewTtlSeconds, verifyPreviewToken } from '../src/frame-preview-token.ts'
import { parseImageContentType, parseImageInfo } from '../src/frame-image-info.ts'
import { assertAttachmentPolicy } from './support/frame-studio-policy-attachment-checks.mts'
import { jpegBytes, pngBytes, webpBytes } from './support/frame-studio-policy-fixtures.mts'
import { assertReadinessPolicy } from './support/frame-studio-policy-readiness-checks.mts'
import { assertOutputVerificationPolicy } from './support/frame-studio-policy-verification-checks.mts'

test('图像信息解析：PNG/JPEG/WebP 尺寸、格式与拒绝原因', () => {
  assert.deepEqual(parseImageInfo(pngBytes(1920, 1080)), {
    ok: true,
    info: { format: 'png', width: 1920, height: 1080, pixels: 2_073_600 },
  })
  assert.deepEqual(parseImageInfo(jpegBytes(1280, 720)), {
    ok: true,
    info: { format: 'jpeg', width: 1280, height: 720, pixels: 921_600 },
  })
  assert.deepEqual(parseImageInfo(webpBytes(640, 480)), {
    ok: true,
    info: { format: 'webp', width: 640, height: 480, pixels: 307_200 },
  })
  assert.deepEqual(parseImageInfo(Buffer.alloc(0)), { ok: false, code: 'EMPTY' })
  assert.deepEqual(parseImageInfo(Buffer.from('not-an-image')), { ok: false, code: 'UNDECODABLE' })
  assert.deepEqual(parseImageInfo(pngBytes(9000, 9000)), { ok: false, code: 'TOO_MANY_PIXELS' })
  assert.equal(parseImageContentType('image/jpg'), 'jpeg')
  assert.equal(parseImageContentType('IMAGE/WEBP; charset=x'), 'webp')
  assert.equal(parseImageContentType('video/mp4'), undefined)
})

test('附图取证：比例缩放、标记、序号、版本、时间与上限', () => {
  assertAttachmentPolicy()
})

test('源就绪判断：上传、确认、定位与失败原因', () => {
  assertReadinessPolicy()
})

test('验图：成功证明 PTS 与各类失败码', () => {
  assertOutputVerificationPolicy()
})

test('预览令牌：时限、篡改、过期与密钥配置', () => {
  assert.equal(previewTtlSeconds(undefined), 30)
  assert.equal(previewTtlSeconds('invalid'), 30)
  assert.equal(previewTtlSeconds('0'), 30)
  assert.equal(previewTtlSeconds('5'), 5)
  assert.equal(previewTtlSeconds('120'), 60)
  const secret = 'preview-secret-synthetic-0123456789'
  const { token, payload } = issuePreviewToken(
    {
      jobId: 'tsk_1',
      assetVersionId: 'av_1',
      outputObjectVersion: 'ov_1',
      nonce: 'nonce-12345678',
      ttlSeconds: 120,
      nowMs: 10_000,
    },
    secret,
  )
  assert.equal(payload.expiresAtMs - payload.issuedAtMs, 60_000)
  const ok = verifyPreviewToken(token, secret, 'tsk_1', 10_000)
  assert.equal(ok.ok, true)
  const tampered = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`
  assert.deepEqual(verifyPreviewToken(tampered, secret, 'tsk_1', 10_000), {
    ok: false,
    code: 'PREVIEW_LINK_INVALID',
  })
  assert.deepEqual(verifyPreviewToken(token, secret, 'tsk_2', 10_000), {
    ok: false,
    code: 'PREVIEW_LINK_INVALID',
  })
  assert.deepEqual(verifyPreviewToken(token, 'another-secret-synthetic-0123456789', 'tsk_1', 10_000), {
    ok: false,
    code: 'PREVIEW_LINK_INVALID',
  })
  assert.deepEqual(verifyPreviewToken(token, secret, 'tsk_1', 70_000), {
    ok: false,
    code: 'PREVIEW_LINK_EXPIRED',
  })
})
