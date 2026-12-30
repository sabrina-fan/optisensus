import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ModelHarness, ModelScenario } from './support/mp-005-harness.mts'
import type { ApiResponse } from './support/identity-http-client.mts'
import type { SummaryView } from './support/budgeted-call-http-fixtures.mts'
import type { SpeechSynthesisView } from '../src/mp-006-synthesis-views.js'
import type { voiceSimulator } from './voice-clone-platform.mts'

type Fixture = {
  h: ModelHarness
  sc: ModelScenario
  projectId: string
  post: (action: string, extra: object, project?: string, cookie?: string) => Promise<ApiResponse>
  summary: () => Promise<SummaryView>
  fault: ReturnType<typeof voiceSimulator>['fault']
  synth: { synthesisProfileKey: string; text: string; rate: number; idempotencyKey: string }
  base: { enrollmentProfileKey: string }
}
function tone() {
  const bytes = Buffer.alloc(32044)
  Buffer.from(
    '52494646247d000057415645666d74201000000001000100803e0000007d00000200100064617461007d0000',
    'hex',
  ).copy(bytes)
  for (let i = 0; i < 16000; i++)
    bytes.writeInt16LE(Math.round(800 * Math.sin((2 * Math.PI * 440 * i) / 16000)), 44 + 2 * i)
  return bytes
}
const versionId = 'av_preview'
const bytes = tone()
const sha256 = createHash('sha256').update(bytes).digest('hex')
async function previewOrder({ h, sc, post, synth }: Fixture) {
  const platform = h.platform!
  const body = { ...synth, idempotencyKey: 'preview-order', text: '试听新版', rate: 1.4 }
  platform.seedUnregisteredVersion({
    versionId,
    ownerNamespace: sc.group.namespace,
    bytes,
    contentType: 'audio/wav',
    fileName: 'tone.wav',
    retentionClass: 'result',
  })
  h.simulator.setSynthesisAudio({
    versionId,
    sha256,
    byteSize: bytes.length,
    sampleRate: 16000,
    durationPts: 16000,
    timeBaseDenominator: 16000,
  })
  const made = await post('synthesize', body)
  assert.equal(made.status, 202)
  const { synthesis } = made.body as { synthesis: SpeechSynthesisView }
  assert.ok(synthesis.usageId)
  h.simulator.setUsageOverride(synthesis.usageId, { assetVersionId: versionId })
  return { body, synthesis }
}

export async function verifyPreview(f: Fixture) {
  const { h, sc, post, summary } = f
  const platform = h.platform!
  const { body, synthesis } = await previewOrder(f)
  const before = await summary()
  const sends = () =>
    h.simulator.requests.filter(
      (r) => r.method === 'POST' && ['/v1/models/invocations', '/v1/speech/syntheses'].includes(r.path),
    ).length
  const count = sends()
  const holds = platform.holdEvents.length
  await h.restart()
  const recovered = await post('recover', body)
  assert.equal(recovered.status, 200)
  assert.ok(!recovered.text.includes('"grant"'))
  assert.deepEqual((recovered.body as { synthesis: SpeechSynthesisView }).synthesis, synthesis)
  assert.equal(platform.readGrants.length, 0)
  await refusalChecks(f, body)
  await wrongReceipt(f, body, synthesis)
  f.fault.source = { retentionUntil: '2020-01-01T00:00:00Z' }
  await denied(post('preview', body), 403)
  f.fault.source = {}
  assert.equal(platform.readGrants.length, 0)
  await listen(f, body, synthesis)
  platform.revokeGrant(platform.readGrants[0]!.grantId)
  await listen(f, body, synthesis)
  assert.equal(platform.readGrants.length, 2)
  assert.ok(platform.readGrants[0]!.grantId !== platform.readGrants[1]!.grantId)
  assert.ok(
    platform.readGrants.every(
      (g) => g.versionId === versionId && g.actorId === sc.group.account.userId && g.purpose === 'preview',
    ),
  )
  await invalidGrants(f, body)
  assert.equal(sends(), count)
  assert.equal(platform.holdEvents.length, holds)
  const after = await summary()
  assert.deepEqual(after.ledgerEntries, before.ledgerEntries)
  assert.deepEqual(after.counts, before.counts)
  assert.deepEqual(after.totals, before.totals)
  h.simulator.setSynthesisAudio(undefined)
}
async function listen(f: Fixture, body: object, original: SpeechSynthesisView) {
  const response = await f.post('preview', body)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const { synthesis, grant } = response.body as {
    synthesis: SpeechSynthesisView
    grant: Record<string, string>
  }
  assert.deepEqual(synthesis, original)
  assert.deepEqual(Object.keys(grant).sort(), ['expiresAt', 'method', 'purpose', 'url', 'versionId'])
  assert.equal(grant.method, 'GET')
  assert.equal(grant.purpose, 'preview')
  assert.equal(grant.versionId, versionId)
  assert.ok(Date.parse(grant.expiresAt!) > Date.now())
  assert.ok(new URL(grant.url!).hostname === '127.0.0.1')
  assert.ok(!f.h.output().includes(grant.url!))
  const audio = await fetch(grant.url!, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(4000),
  }).catch(() => assert.fail('试听读取失败'))
  assert.equal(audio.status, 200)
  assert.equal(audio.headers.get('content-type'), 'audio/wav')
  assert.ok(bytes.equals(Buffer.from(await audio.arrayBuffer())))
}

async function denied(response: Promise<ApiResponse>, status: number) {
  const result = await response
  assert.equal(result.status, status)
  assert.ok(!result.text.includes('sig=') && !result.text.includes('"grant"'))
}
async function refusalChecks({ post, h, sc, projectId, synth, base, fault }: Fixture, body: object) {
  const ns = sc.group.namespace
  const viewer = await h.addViewer(sc)
  const member = await h.addMember(sc)
  await denied(post('preview', body, projectId, viewer.cookie), 403)
  await denied(post('preview', body, projectId, member.cookie), 409)
  await denied(post('preview', body, projectId, (await h.newScenario('ic')).group.account.cookie), 403)
  await denied(post('preview', body, (await h.createProject(sc)).id), 403)
  await denied(post('preview', { ...body, versionId: 'av_other' }), 403)
  await denied(post('preview?versionId=av_other', body), 400)
  for (const extra of [
    { outputVersionId: versionId },
    { audio: { versionId } },
    { purpose: 'transfer' },
    { synthesisId: 'syn_other' },
    { voice: 'clone:other' },
  ])
    await denied(post('preview', { ...body, ...extra }), 400)
  await denied(post('preview', { ...body, idempotencyKey: 'missing-order' }), 404)
  await denied(post('preview', { ...body, text: synth.text }), 409)
  await denied(post('preview', { ...body, rate: synth.rate }), 409)
  await denied(post('preview', { ...body, synthesisProfileKey: 'preset' }), 403)
  for (const key of [base.enrollmentProfileKey, synth.synthesisProfileKey]) {
    h.simulator.setAuthorization(ns, key, 'revoked', null)
    await denied(post('preview', body), 403)
    h.simulator.setAuthorization(ns, key, 'active', '2020-01-01T00:00:00.000Z')
    await denied(post('preview', body), 403)
    h.simulator.setAuthorization(ns, key, 'active', null)
  }
  fault.afterVersion = () => h.simulator.setAuthorization(ns, synth.synthesisProfileKey, 'revoked', null)
  await denied(post('preview', body), 403)
  fault.afterVersion = undefined
  h.simulator.setAuthorization(ns, synth.synthesisProfileKey, 'active', null)
}
async function wrongReceipt({ h, post, fault }: Fixture, body: object, original: SpeechSynthesisView) {
  for (const patch of [
    { status: 'synthesizing' },
    { status: 'failed' },
    { completedAt: null },
    { audio: null },
  ]) {
    h.simulator.setSpeechExtra(patch)
    await denied(post('preview', body), 409)
  }
  h.simulator.setSpeechExtra(undefined)
  for (const patch of [
    { synthesisId: 'syn_other' },
    { audio: { ...original.audio, versionId: 'av_other' } },
  ]) {
    fault.lookup = patch
    await denied(post('preview', body), 409)
  }
  fault.lookup = {}
  h.simulator.setUsageOverride(original.usageId!, { assetVersionId: 'av_other' })
  await denied(post('preview', body), 409)
  h.simulator.setUsageOverride(original.usageId!, { assetVersionId: versionId })
  for (const patch of [
    { versionId: 'av_other' },
    { sha256: 'e'.repeat(64) },
    { contentType: 'video/mp4' },
    { byteSize: bytes.length - 1 },
    { status: 'pending_delete' },
    { retentionUntil: '2020-01-01T00:00:00Z' },
  ]) {
    fault.version = patch
    await denied(post('preview', body), 409)
  }
  fault.version = {}
}
async function invalidGrants({ h, post, fault }: Fixture, body: object) {
  for (const patch of [
    { purpose: 'transfer' },
    { versionId: 'av_other' },
    { expiresAt: '2020-01-01T00:00:00Z' },
    { expiresAt: '2999-01-01T00:00:00Z' },
    { method: 'PUT' },
    { url: 'file:///not-preview' },
  ]) {
    fault.grant = patch
    await denied(post('preview', body), 502)
  }
  fault.grant = {}
  assert.ok(h.platform!.readGrants.every((g) => g.purpose === 'preview' && g.versionId === versionId))
  assert.ok(!h.output().includes('sig='))
}
