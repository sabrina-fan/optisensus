import assert from 'node:assert/strict'
import { test } from 'node:test'
import { probeMediaSource, probeMediaWithGrant } from '../src/media-primitives.ts'
import {
  CALLER,
  assertError,
  contextOf,
  grantOf,
  issuerOf,
  sourceOf,
  spyProbeClient,
  type IssuerOptions,
} from './support/media-primitives-fixtures.mts'

test('probe 原语：跨命名空间、来源所有权与 actor 不一致均在签发前拒绝', async () => {
  const issuer = issuerOf()
  const namespaceMismatch = assertError(
    await probeMediaSource({
      platform: issuer,
      media: spyProbeClient(),
      caller: CALLER,
      context: contextOf({ namespace: 'wb:other' }),
      source: sourceOf(),
      purpose: 'transfer',
    }),
    'MEDIA_OWNERSHIP_MISMATCH',
    'context_namespace_mismatch',
  )
  assert.equal(namespaceMismatch.retryable, false)
  assert.equal(issuer.calls.length, 0)

  const sourceMismatch = assertError(
    await probeMediaSource({
      platform: issuer,
      media: spyProbeClient(),
      caller: CALLER,
      context: contextOf(),
      source: sourceOf({ ownerNamespace: 'wb:other' }),
      purpose: 'transfer',
    }),
    'MEDIA_OWNERSHIP_MISMATCH',
    'source_owner_mismatch',
  )
  assert.equal(sourceMismatch.retryable, false)

  assertError(
    await probeMediaSource({
      platform: issuer,
      media: spyProbeClient(),
      caller: CALLER,
      context: contextOf({ actorId: 'user-2' }),
      source: sourceOf(),
      purpose: 'transfer',
    }),
    'MEDIA_OWNERSHIP_MISMATCH',
    'context_actor_mismatch',
  )
  assert.equal(issuer.calls.length, 0)
})

test('probe 原语：非法授权字段与不安全 http 授权不调用探针', async () => {
  const grantCases: Array<[IssuerOptions, string]> = [
    [{ versionId: 'av_other' }, 'grant_version_mismatch'],
    [{ method: 'POST' }, 'grant_method_invalid'],
    [{ purpose: 'preview' }, 'grant_purpose_mismatch'],
    [{ url: 'synthetic-source-without-scheme' }, 'grant_url_invalid'],
  ]
  for (const [options, reason] of grantCases) {
    let probeCalled = false
    assertError(
      await probeMediaSource({
        platform: issuerOf(options),
        media: spyProbeClient(() => {
          probeCalled = true
        }),
        caller: CALLER,
        context: contextOf(),
        source: sourceOf(),
        purpose: 'transfer',
      }),
      'MEDIA_GRANT_INVALID',
      reason,
    )
    assert.equal(probeCalled, false, reason)
  }
  let httpsProbeCalled = false
  assertError(
    await probeMediaSource({
      platform: issuerOf({ url: 'http://127.0.0.1:9/source' }),
      media: spyProbeClient(() => {
        httpsProbeCalled = true
      }),
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      purpose: 'transfer',
      requireHttpsGrant: true,
    }),
    'MEDIA_GRANT_INVALID',
    'grant_https_required',
  )
  assert.equal(httpsProbeCalled, false)
})

test('probe 原语：篡改授权摘要与签发不可用返回显式失败码', async () => {
  let probeCalled = false
  const tampered = assertError(
    await probeMediaWithGrant({
      media: spyProbeClient(() => {
        probeCalled = true
      }),
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      readGrant: grantOf({ sha256: 'b'.repeat(64) }),
    }),
    'MEDIA_GRANT_INVALID',
    'grant_digest_mismatch',
  )
  assert.equal(tampered.retryable, false)
  assert.equal(probeCalled, false)

  const issuerError = Object.assign(new Error('platform down'), {
    code: 'PLATFORM_RESPONSE_INVALID',
    status: 502,
    retryable: true,
  })
  const unavailable = assertError(
    await probeMediaSource({
      platform: issuerOf({ error: issuerError }),
      media: spyProbeClient(),
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      purpose: 'transfer',
    }),
    'MEDIA_GRANT_UNAVAILABLE',
  )
  assert.equal(unavailable.status, 502)
  assert.equal(unavailable.platformCode, 'PLATFORM_RESPONSE_INVALID')
  assert.equal(unavailable.retryable, true)
})
