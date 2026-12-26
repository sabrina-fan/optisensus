import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProbeResultV3 } from '../src/mp-003-contract.ts'
import {
  MEDIA_PRIMITIVE_CAPABILITIES,
  issueMediaReadGrant,
  probeMediaSource,
  reservedMediaPrimitive,
  type MediaAuditEvent,
} from '../src/media-primitives.ts'
import { startMp003Simulator } from './support/mp-003-simulator.mts'
import {
  CALLER,
  TRACE,
  assertError,
  assertFound,
  contextOf,
  issuerOf,
  probeBody,
  simulatorCall,
  sourceOf,
} from './support/media-primitives-fixtures.mts'

async function rotatedVfrProbe() {
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  try {
    const assetVersionId = 'av_probe_rotated_vfr'
    simulator.setProbeOverride((base) => {
      const { audioCodec: _audioCodec, ...rest } = base
      return {
        ...rest,
        width: 2160,
        height: 3840,
        codedWidth: 3840,
        codedHeight: 2160,
        rotation: 90,
        firstPts: 500,
        durationPts: 4200,
        timeBaseNumerator: 1,
        timeBaseDenominator: 1000,
        frameRateNumerator: 60_000,
        frameRateDenominator: 1001,
        endConfirmed: false,
        endReason: 'moov_pts_missing',
        hasAudio: false,
        videoCodec: 'hevc',
        formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
      }
    })
    const sourceBytes = Buffer.from('synthetic-source-bytes-never-written')
    const originalBytes = Buffer.from(sourceBytes)
    const issuer = issuerOf()
    const audits: MediaAuditEvent[] = []
    const result = assertFound(
      await simulatorCall(simulator, {
        platform: issuer,
        source: sourceOf({ assetVersionId, objectVersion: assetVersionId }),
        requireEndConfirmed: false,
        onAudit: (event) => audits.push(event),
      }),
    )
    return { simulator, assetVersionId, sourceBytes, originalBytes, issuer, audits, result }
  } catch (error) {
    await simulator.close()
    throw error
  }
}

const EXPECTED_ROTATED_PROBE: ProbeResultV3 = {
  assetVersionId: 'av_probe_rotated_vfr',
  sourceObjectVersion: 'av_probe_rotated_vfr',
  width: 2160,
  height: 3840,
  codedWidth: 3840,
  codedHeight: 2160,
  rotation: 90,
  firstPts: 500,
  durationPts: 4200,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  frameRateNumerator: 60_000,
  frameRateDenominator: 1001,
  endConfirmed: false,
  endReason: 'moov_pts_missing',
  hasAudio: false,
  videoCodec: 'hevc',
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
}

test('probe 原语：旋转、可变帧率、无音轨字段等价，原片不被修改', async () => {
  const { simulator, sourceBytes, originalBytes, issuer, result } = await rotatedVfrProbe()
  try {
    assert.deepEqual(result.probe, EXPECTED_ROTATED_PROBE)
    assert.equal('audioCodec' in result.probe, false)
    assert.deepEqual(result.geometry, {
      ok: true,
      width: 2160,
      height: 3840,
      codedWidth: 3840,
      codedHeight: 2160,
      rotation: 90,
      swapped: true,
      orientation: 'portrait',
    })
    assert.deepEqual(sourceBytes, originalBytes)
    assert.deepEqual(issuer.calls, [{ versionId: 'av_probe_rotated_vfr', purpose: 'transfer' }])
    assert.equal(simulator.requests.filter((entry) => entry.path === '/v3/media/probe').length, 1)
  } finally {
    await simulator.close()
  }
})

test('probe 原语：请求体、读取授权传递与审计记录符合契约且不泄漏凭据', async () => {
  const { simulator, assetVersionId, audits, result } = await rotatedVfrProbe()
  try {
    const body = probeBody(simulator.requests)
    assert.deepEqual(Object.keys(body).sort(), ['assetVersionId', 'context', 'contractVersion', 'source'])
    assert.equal(body.contractVersion, '0.3.0')
    assert.equal(body.assetVersionId, assetVersionId)
    assert.deepEqual(body.context, contextOf())
    assert.deepEqual(
      {
        role: result.readGrant.role,
        url: result.readGrant.url,
        sha256: result.readGrant.sha256,
        byteSize: result.readGrant.byteSize,
        objectVersion: result.readGrant.objectVersion,
      },
      {
        role: 'source',
        url: 'http://127.0.0.1:9/synthetic-source?token=redacted-token',
        sha256: sourceOf().sha256,
        byteSize: sourceOf().byteSize,
        objectVersion: assetVersionId,
      },
    )
    assert.equal(simulator.executions.size, 0)
    assert.equal(
      simulator.requests.some((entry) => entry.path === '/v3/media/jobs'),
      false,
    )
    assert.equal(audits.length, 1)
    const { durationMs, ...audit } = audits[0]!
    assert.ok(durationMs >= 0)
    assert.deepEqual(audit, {
      operation: 'media.probe',
      contractVersion: '0.3.0',
      assetVersionId,
      objectVersion: assetVersionId,
      namespace: CALLER.ownerNamespace,
      actorId: CALLER.actorId,
      traceId: TRACE,
      purpose: 'transfer',
      outcome: 'found',
      code: null,
      reason: null,
      status: null,
      platformCode: null,
      retryable: false,
    })
    assert.equal(JSON.stringify(audits).includes('redacted-token'), false)
    assert.equal(JSON.stringify(audits).includes('http://127.0.0.1:9'), false)
  } finally {
    await simulator.close()
  }
})

test('probe 原语：默认严格展示/编码尺寸一致，显式放宽时保留原始尺寸字段', async () => {
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  try {
    const assetVersionId = 'av_probe_coded_1088'
    simulator.setProbeOverride((base) => ({
      ...base,
      width: 1920,
      height: 1080,
      codedWidth: 1920,
      codedHeight: 1088,
      rotation: 0,
    }))
    const overrides = {
      source: sourceOf({ assetVersionId, objectVersion: assetVersionId }),
      requireEndConfirmed: false,
    }
    const strict = assertError(
      await simulatorCall(simulator, overrides),
      'MEDIA_PROBE_INVALID',
      '展示尺寸与编码尺寸和旋转不一致',
    )
    assert.equal(strict.retryable, false)
    const loose = assertFound(
      await simulatorCall(simulator, { ...overrides, requireDisplayGeometryMatch: false }),
    )
    assert.deepEqual(
      {
        width: loose.probe.width,
        height: loose.probe.height,
        codedWidth: loose.probe.codedWidth,
        codedHeight: loose.probe.codedHeight,
        rotation: loose.probe.rotation,
      },
      { width: 1920, height: 1080, codedWidth: 1920, codedHeight: 1088, rotation: 0 },
    )
    assert.equal(loose.geometry.codedHeight, 1088)
    assert.equal(loose.geometry.orientation, 'landscape')
    assert.equal(simulator.executions.size, 0)
  } finally {
    await simulator.close()
  }
})

test('probe 原语：默认要求结束确认，显式放宽时保留 endConfirmed/endReason', async () => {
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  try {
    simulator.setProbeOverride({ endConfirmed: false, endReason: 'eof_not_reached' })
    const issuer = issuerOf()
    const overrides = { platform: issuer, purpose: 'preview' as const }
    const strict = assertError(
      await simulatorCall(simulator, overrides),
      'MEDIA_PROBE_INDETERMINATE',
      'source_end_not_confirmed',
    )
    assert.equal(strict.retryable, false)
    assert.equal(strict.status, null)
    assert.equal(strict.platformCode, null)
    const relaxed = assertFound(await simulatorCall(simulator, { ...overrides, requireEndConfirmed: false }))
    assert.equal(relaxed.probe.endConfirmed, false)
    assert.equal(relaxed.probe.endReason, 'eof_not_reached')
    assert.equal(simulator.executions.size, 0)
  } finally {
    await simulator.close()
  }
})

test('probe 原语：issueMediaReadGrant 独立入口校验并返回标准 ReadGrantV3', async () => {
  const issuer = issuerOf({ url: 'https://synthetic.local/source?token=secret' })
  const issued = await issueMediaReadGrant({
    platform: issuer,
    caller: CALLER,
    source: sourceOf(),
    purpose: 'preview',
  })
  assert.equal(issued.kind, 'ok')
  if (issued.kind !== 'ok') return
  assert.deepEqual(issued.readGrant, {
    role: 'source',
    url: 'https://synthetic.local/source?token=secret',
    expiresAt: issued.readGrant.expiresAt,
    sha256: sourceOf().sha256,
    byteSize: sourceOf().byteSize,
    objectVersion: sourceOf().objectVersion,
  })
  assert.equal(issuer.calls[0]?.purpose, 'preview')
  const invalidSource = await issueMediaReadGrant({
    platform: issuerOf(),
    caller: CALLER,
    source: sourceOf({ sha256: 'not-a-sha' }),
    purpose: 'transfer',
  })
  assert.equal(invalidSource.kind, 'error')
  if (invalidSource.kind === 'error') assert.equal(invalidSource.code, 'MEDIA_SOURCE_INVALID')
})

test('probe 原语：不兼容契约显式失败，未迁移原语仅预留接口', async () => {
  const issuer = issuerOf()
  let probeCalled = false
  const incompatible = assertError(
    await probeMediaSource({
      platform: issuer,
      media: {
        async probeMediaV3() {
          probeCalled = true
          return { kind: 'error' as const, status: null, code: 'UNAVAILABLE', retryable: true as const }
        },
      },
      caller: CALLER,
      context: contextOf(),
      source: sourceOf(),
      purpose: 'transfer',
      contractVersion: '0.2.0',
    }),
    'MEDIA_CONTRACT_UNSUPPORTED',
    'unsupported_contract_version',
  )
  assert.equal(incompatible.retryable, false)
  assert.equal(issuer.calls.length, 0)
  assert.equal(probeCalled, false)
  const supported = MEDIA_PRIMITIVE_CAPABILITIES.find((entry) => entry.operation === 'media.probe')
  assert.equal(supported?.migrated, true)
  for (const operation of [
    'media.frame',
    'media.audio-extract',
    'media.concat',
    'media.crop',
    'media.transcode',
  ] as const) {
    const capability = MEDIA_PRIMITIVE_CAPABILITIES.find((entry) => entry.operation === operation)
    assert.equal(capability?.migrated, false, operation)
    const reserved = reservedMediaPrimitive(operation)
    assert.equal(reserved.kind, 'error')
    assert.equal(reserved.code, 'MEDIA_PRIMITIVE_NOT_IMPLEMENTED')
    assert.equal(reserved.operation, operation)
    assert.equal(reserved.retryable, false)
  }
})
