import assert from 'node:assert/strict'
import { syntheticPng } from './assets-http-flow.mts'
import { assertNoRemakeLeaks, referencesOf } from './remake-http-harness-assertions.mts'
import type { RemakeHarness, RemakeScenario } from './remake-http-harness-types.mts'
import { frameSubmissions, probeRequests } from './remake-http-flow-helpers.mts'

type ProbeCase = {
  label: string
  status: number
  code: string
  setup: () => void
}

function probeCase(label: string, status: number, code: string, setup: () => void): ProbeCase {
  return { label, status, code, setup }
}

function probeFailureCases(h: RemakeHarness): ProbeCase[] {
  return [
    probeCase('探针拒绝', 422, 'REMAKE_SOURCE_PROBE_REJECTED', () =>
      h.simulator.failNextProbe(422, 'UNSUPPORTED_MEDIA', false),
    ),
    probeCase('探针不可用', 503, 'REMAKE_PROBE_UNAVAILABLE', () =>
      h.simulator.failNextProbe(503, 'UNAVAILABLE', true),
    ),
    probeCase('结束位置未确认', 422, 'REMAKE_SOURCE_INDETERMINATE', () =>
      h.simulator.setProbeOverride({ endConfirmed: false, endReason: 'eof_not_reached' }),
    ),
    probeCase('展示尺寸与编码尺寸不一致', 422, 'REMAKE_SOURCE_PROBE_INVALID', () =>
      h.simulator.setProbeOverride({ codedWidth: 1280 }),
    ),
    probeCase('旋转方向无效', 422, 'REMAKE_SOURCE_PROBE_INVALID', () =>
      h.simulator.setProbeOverride({ rotation: 45 }),
    ),
    probeCase('探针版本不一致', 422, 'REMAKE_SOURCE_PROBE_MISMATCH', () =>
      h.simulator.setProbeOverride({ assetVersionId: 'av_other' }),
    ),
    probeCase('探针对象版本不一致', 422, 'REMAKE_SOURCE_PROBE_MISMATCH', () =>
      h.simulator.setProbeOverride({ sourceObjectVersion: 'av_other' }),
    ),
    probeCase('探针额外字段', 422, 'REMAKE_SOURCE_PROBE_INVALID', () =>
      h.simulator.setProbeOverride((base) => ({ ...base, unexpected: true })),
    ),
    probeCase('探针缺字段', 422, 'REMAKE_SOURCE_PROBE_INVALID', () =>
      h.simulator.setProbeOverride((base) => {
        const rest = { ...base }
        delete rest.codedHeight
        return rest
      }),
    ),
    probeCase('探针音频标记非法', 422, 'REMAKE_SOURCE_PROBE_INVALID', () =>
      h.simulator.setProbeOverride({ hasAudio: 'yes' }),
    ),
  ]
}

async function verifySourceAssetFailures(h: RemakeHarness, sc: RemakeScenario): Promise<void> {
  const probesBeforeNonVideo = probeRequests(h).length
  const png = await h.uploadVideo(sc, {
    bytes: syntheticPng(3),
    fileName: '封面.png',
    contentType: 'image/png',
  })
  const nonVideo = await h.importReference(sc, {
    assetId: png.asset.id,
    versionId: png.version.versionId,
  })
  assert.equal(nonVideo.status, 422, nonVideo.text)
  assert.equal((nonVideo.body as { code?: string }).code, 'REMAKE_SOURCE_NOT_VIDEO')
  assert.equal(probeRequests(h).length, probesBeforeNonVideo)
  assertNoRemakeLeaks(nonVideo)

  const video = await h.uploadVideo(sc, { seed: 31 })
  const missing = await h.importReference(sc, {
    assetId: video.asset.id,
    versionId: 'av_missing',
  })
  assert.equal(missing.status, 404, missing.text)
  assert.equal((missing.body as { code?: string }).code, 'REMAKE_SOURCE_NOT_FOUND')

  for (const body of [
    { assetId: video.asset.id },
    { assetId: video.asset.id, versionId: video.version.versionId, ownerNamespace: 'ns_x' },
    { assetId: video.asset.id, versionId: video.version.versionId, extra: 1 },
  ]) {
    const malformed = await h.importReference(sc, body)
    assert.equal(malformed.status, 400, malformed.text)
    assert.equal((malformed.body as { code?: string }).code, 'INVALID_INPUT')
    assertNoRemakeLeaks(malformed)
  }

  const pendingDelete = await h.uploadVideo(sc, { seed: 32 })
  assert.equal(h.platform.markPendingDelete(pendingDelete.version.versionId), true)
  const unavailable = await h.importReference(sc, {
    assetId: pendingDelete.asset.id,
    versionId: pendingDelete.version.versionId,
  })
  assert.equal(unavailable.status, 409, unavailable.text)
  assert.equal((unavailable.body as { code?: string }).code, 'REMAKE_SOURCE_UNAVAILABLE')
}

async function verifyProbeRejections(
  h: RemakeHarness,
  sc: RemakeScenario,
  probeCases: ProbeCase[],
): Promise<void> {
  const submissionsBefore = frameSubmissions(h).length
  const probesBefore = probeRequests(h).length
  for (const [index, entry] of probeCases.entries()) {
    const source = await h.uploadVideo(sc, { seed: 40 + index })
    entry.setup()
    const rejected = await h.importReference(sc, {
      assetId: source.asset.id,
      versionId: source.version.versionId,
    })
    h.simulator.setProbeOverride(undefined)
    assert.equal(rejected.status, entry.status, `${entry.label} -> ${rejected.text}`)
    assert.equal((rejected.body as { code?: string }).code, entry.code, entry.label)
    assertNoRemakeLeaks(rejected)
    assert.equal(referencesOf(await h.listReferences(sc)).length, 0, entry.label)
  }
  assert.ok(probeRequests(h).length > probesBefore)
  assert.equal(frameSubmissions(h).length, submissionsBefore)

  const healthy = await h.uploadVideo(sc, { seed: 60 })
  const good = await h.importReference(sc, {
    assetId: healthy.asset.id,
    versionId: healthy.version.versionId,
  })
  assert.equal(good.status, 201, good.text)
  assert.equal(referencesOf(await h.listReferences(sc)).length, 1)
}

export async function runSourceFlow(h: RemakeHarness): Promise<void> {
  const sc = await h.scenario('sources', 'ic')
  await verifySourceAssetFailures(h, sc)
  await verifyProbeRejections(h, sc, probeFailureCases(h))
}
