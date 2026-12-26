import assert from 'node:assert/strict'
import { test } from 'node:test'
import { probeMediaSource, probeMediaWithGrant } from '../src/media-primitives.ts'
import { startMp003Simulator } from './support/mp-003-simulator.mts'
import {
  CALLER,
  assertError,
  assertInvalidOverride,
  contextOf,
  grantOf,
  hangingClient,
  issuerOf,
  simulatorCall,
  sourceOf,
  spyProbeClient,
} from './support/media-primitives-fixtures.mts'

test('probe 原语：平台拒绝、不可用与限流映射为稳定失败码', async () => {
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  try {
    simulator.failNextProbe(422, 'UNSUPPORTED_MEDIA', false)
    const rejected = assertError(await simulatorCall(simulator), 'MEDIA_PROBE_REJECTED')
    assert.equal(rejected.status, 422)
    assert.equal(rejected.platformCode, 'UNSUPPORTED_MEDIA')
    assert.equal(rejected.retryable, false)

    simulator.failNextProbe(503, 'MEDIA_UNAVAILABLE', true)
    const unavailable = assertError(await simulatorCall(simulator), 'MEDIA_PROBE_UNAVAILABLE')
    assert.equal(unavailable.status, 503)
    assert.equal(unavailable.platformCode, 'MEDIA_UNAVAILABLE')
    assert.equal(unavailable.retryable, true)

    simulator.failNextProbe(429, 'RATE_LIMITED', true)
    const rateLimited = assertError(await simulatorCall(simulator), 'MEDIA_PROBE_UNAVAILABLE')
    assert.equal(rateLimited.retryable, true)
    assert.equal(simulator.executions.size, 0)
  } finally {
    await simulator.close()
  }
})

test('probe 原语：损坏或非法结果、版本错配映射为显式失败且无副作用', async () => {
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  try {
    const invalidCases: Array<[Record<string, unknown>, string]> = [
      [{ rotation: 45 }, '旋转方向无效'],
      [{ codedWidth: 1280 }, '展示尺寸与编码尺寸和旋转不一致'],
      [{ hasAudio: 'yes' }, 'probe_audio_flag_invalid'],
      [{ videoCodec: '' }, 'probe_codec_missing'],
    ]
    for (const [override, reason] of invalidCases) {
      await assertInvalidOverride(simulator, override, reason)
    }
    await assertInvalidOverride(
      simulator,
      (base: Record<string, unknown>) => ({ ...base, unexpected: true }),
      'probe_fields_invalid',
    )
    await assertInvalidOverride(simulator, { endConfirmed: 'yes' }, 'probe_response_invalid', 200)
    await assertInvalidOverride(
      simulator,
      (base: Record<string, unknown>) => {
        const rest = { ...base }
        delete rest.codedHeight
        return rest
      },
      'probe_fields_invalid',
    )
    simulator.setProbeOverride({ assetVersionId: 'av_other' })
    assertError(await simulatorCall(simulator), 'MEDIA_PROBE_MISMATCH', 'probe_version_mismatch')
    simulator.setProbeOverride({ sourceObjectVersion: 'av_other' })
    assertError(await simulatorCall(simulator), 'MEDIA_PROBE_MISMATCH', 'probe_object_version_mismatch')
    simulator.setProbeOverride(undefined)
    assert.equal(simulator.executions.size, 0)
  } finally {
    simulator.setProbeOverride(undefined)
    await simulator.close()
  }
})

test('probe 原语：超时与在途取消在传输层显式失败', async () => {
  const timedOut = assertError(
    await probeMediaSource({
      platform: issuerOf(),
      media: hangingClient(5_000),
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      purpose: 'transfer',
      timeoutMs: 25,
      requireHttpsGrant: false,
    }),
    'MEDIA_PROBE_TIMEOUT',
  )
  assert.equal(timedOut.retryable, true)
  assert.equal(timedOut.status, null)

  const inFlight = new AbortController()
  setTimeout(() => inFlight.abort(), 15)
  const cancelledInFlight = assertError(
    await probeMediaSource({
      platform: issuerOf(),
      media: hangingClient(5_000),
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      purpose: 'transfer',
      timeoutMs: 5_000,
      signal: inFlight.signal,
      requireHttpsGrant: false,
    }),
    'MEDIA_PROBE_CANCELLED',
  )
  assert.equal(cancelledInFlight.retryable, false)
})

test('probe 原语：发送前取消不签发授权也不调用探针', async () => {
  const preAborted = new AbortController()
  preAborted.abort()
  const issuer = issuerOf()
  let called = false
  const cancelledBefore = assertError(
    await probeMediaSource({
      platform: issuer,
      media: spyProbeClient(() => {
        called = true
      }),
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      purpose: 'transfer',
      signal: preAborted.signal,
    }),
    'MEDIA_PROBE_CANCELLED',
  )
  assert.equal(cancelledBefore.retryable, false)
  assert.equal(issuer.calls.length, 0)
  assert.equal(called, false)
})

test('probe 原语：签发或传入的授权过期均在发送前失败', async () => {
  const expiredAt = new Date(Date.now() - 60_000).toISOString()
  let probeCalled = false
  const client = spyProbeClient(() => {
    probeCalled = true
  })
  const expiredGrant = assertError(
    await probeMediaSource({
      platform: issuerOf({ expiresAt: expiredAt }),
      media: client,
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      purpose: 'transfer',
    }),
    'MEDIA_GRANT_EXPIRED',
  )
  assert.equal(expiredGrant.retryable, false)
  assert.equal(probeCalled, false)
  const passedExpired = assertError(
    await probeMediaWithGrant({
      media: client,
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      readGrant: grantOf({ expiresAt: expiredAt }),
    }),
    'MEDIA_GRANT_EXPIRED',
  )
  assert.equal(passedExpired.retryable, false)
  assert.equal(probeCalled, false)
})
