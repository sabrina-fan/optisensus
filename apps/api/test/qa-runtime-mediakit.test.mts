import type { SummaryView } from './support/usage-http-harness.mts'
import { depthJob } from './support/qa-runtime-mediakit-depth.mts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Type } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { loop, profile, type Kind } from './support/qa-runtime-mediakit-loop.mts'
import { vendor, clip, digest } from './support/qa-runtime-mediakit-vendor.mts'
import { uploadNewAsset } from './support/assets-http-flow.mts'
import { analyzeDub, type DubRequest } from '../src/popost/dub-gateway.ts'
import type { ModelGatewayApi } from '../src/platform-gateway-types.ts'
type Runtime = Awaited<ReturnType<typeof loop>>
// The Nest modules have decorators. Use the same compiled constructors as the HTTP process.
async function compiled(file: string, name: string) {
  const mod: unknown = await import(new URL('../dist/' + file + '.js', import.meta.url).href)
  assert.ok(mod && typeof mod === 'object' && Object.hasOwn(mod, name))
  const member: unknown = Reflect.get(mod, name)
  assert.ok(typeof member === 'function' && member.prototype)
  return member as Type<unknown>
}
async function connect(t: TestContext, r: Runtime) {
  const AppModule = await compiled('app.module', 'AppModule')
  const PlatformGatewayService = await compiled('platform-gateway.service', 'PlatformGatewayService')
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false })
  t.after(() => app.close())
  const scope = {
    workspaceId: r.group.workspaceId,
    workbench: 'ic' as const,
    ownerNamespace: r.group.namespace,
    projectId: r.project.id,
    userId: r.group.account.userId,
  }
  const gateway =
    app.get<import('../src/platform-gateway.service.ts').PlatformGatewayService>(PlatformGatewayService)
  const model: ModelGatewayApi = gateway.forModel(scope, scope.userId)
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  return { model, scope, caller, gateway }
}
type Connection = Awaited<ReturnType<typeof connect>>
async function upload(r: Runtime, bytes: Buffer, video = false) {
  const mediaType = video ? 'video/mp4' : 'audio/wav'
  const { asset, version, sha256 } = await uploadNewAsset(r.ctx, r.group, r.project, {
    fileName: video ? 'sample.mp4' : 'sample.wav',
    bytes,
    contentType: mediaType,
    name: '合成回环',
    category: video ? 'video' : 'audio',
    purpose: 'source',
  })
  return { assetId: asset.id, sample: { assetVersionId: version.versionId, digest: sha256, mediaType } }
}
async function usage(c: Connection, id: string, kind: Kind) {
  const inv = await c.model.getInvocation(c.caller, id, randomUUID())
  assert.ok(!/https?:|Bearer |[?&](?:signature|token)=/iu.test(JSON.stringify(inv)))
  assert.equal(inv.provider, 'volcengine-mediakit')
  assert.equal(inv.profileKey, profile(kind))
  assert.equal(inv.modelId, kind)
  assert.equal(inv.status, 'succeeded')
  assert.equal(inv.configVersion, 1)
  assert.ok(inv.usageId)
  const detail = await c.model.getUsageDetail(c.caller, inv.usageId, randomUUID())
  assert.equal(detail.state, 'unknown')
  assert.equal(detail.receipts.length, 1)
  assert.equal(detail.receipts[0]?.providerRequestId, inv.providerRequestId)
  assert.equal(detail.receipts[0]?.outcome, 'succeeded')
  assert.ok(
    detail.receipts[0]?.meters.some(
      (m) => m.unit === 'provider_fee_micros' && m.source === 'unknown' && m.quantity === null,
    ),
  )
  if (kind !== 'video-depth') assert.equal(inv.usage?.audioMs, 3000)
  return inv
}

async function balances(r: Runtime, ids: (string | null)[]) {
  const res = await r.ctx.client.request(
    '/v1/workbench/workspaces/' + r.group.workspaceId + '/workbenches/ic/usage/summary',
    { cookie: r.group.account.cookie },
  )
  assert.equal(res.status, 200)
  const view = res.body as SummaryView
  assert.equal(new Set(ids).size, 4)
  assert.equal(view.reservations.length, 4)
  assert.deepEqual(new Set(view.reservations.map((x) => x.usageId)), new Set(ids))
  assert.ok(view.reservations.every((x) => x.status === 'reserved' && x.settledAmount === 0))
  assert.equal(
    view.ledgerEntries.filter((x) => x.kind === 'review' && x.reason === 'platform_usage_unknown').length,
    4,
  )
  assert.equal(view.ledgerEntries.filter((x) => x.kind === 'reserve').length, 4)
  assert.equal(view.totals.settledAmount, 0)
}
type Artifact = { platformVersionId: string; digest: string; byteSize: number }
async function read(r: Runtime, c: Connection, artifact: Artifact, expected: Buffer) {
  const grant = await c.gateway.forAssets().issueReadGrant(c.caller, artifact.platformVersionId, 'transfer')
  assert.ok(new URL(grant.url).origin === r.origin)
  const response = await fetch(grant.url, { signal: AbortSignal.timeout(5000), redirect: 'error' })
  assert.equal(response.status, 200)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(bytes.length, artifact.byteSize)
  assert.equal(digest(bytes), artifact.digest)
  assert.equal(digest(bytes), digest(expected))
}
async function denied(c: Connection, r: Runtime, req: DubRequest, id: string) {
  const other = { ...c.caller, actorId: 'mk-foreign' }
  await assert.rejects(c.model.getInvocation(other, id, randomUUID()), { code: 'MODEL_ACCESS_DENIED' })
  const otherModel = c.gateway.forModel(c.scope, other.actorId)
  await assert.rejects(otherModel.getInvocation(other, id, randomUUID()), {
    code: 'MODEL_INVOCATION_NOT_FOUND',
  })
  await assert.rejects(
    async () => c.model.getInvocation({ ...c.caller, ownerNamespace: 'mk-foreign' }, id, randomUUID()),
    { code: 'OWNER_NAMESPACE_MISMATCH' },
  )
  await r.post('profiles/' + profile('detect-voice-activity') + '/authorization', { state: 'revoked' }, 200)
  await assert.rejects(analyzeDub({ ...req, trackVersion: 'track-2' }), { code: 'POPOST_MEDIA_INVALID' })
}
type Vendor = Awaited<ReturnType<typeof vendor>>
async function dub(c: Connection, r: Runtime, v: Vendor) {
  const { sample } = await upload(r, v.audio)
  const req: DubRequest = {
    ...c,
    trace: randomUUID(),
    sample,
    trackVersion: 'track-1',
    durationMs: 3000,
    hasAudio: true,
    automatic: true,
    volume: 0.6,
    settings: {
      mode: 'separate',
      scene: 'Audio',
      align: true,
      vadProfile: profile('detect-voice-activity'),
      separationProfile: profile('separate-voice'),
    },
  }
  const silent = await analyzeDub({ ...req, automatic: false, volume: 0 })
  assert.equal(silent.separation, undefined)
  assert.equal(silent.vad, undefined)
  const skipped = await analyzeDub({ ...req, hasAudio: false })
  assert.equal(skipped.vad, undefined)
  assert.equal(v.tasks.size, 0)
  const result = await analyzeDub(req)
  assert.ok(result.separation && result.vad)
  assert.deepEqual(result.vad.segments, [
    { startMs: 250, endMs: 1120 },
    { startMs: 1050, endMs: 2880 },
  ])
  assert.deepEqual(result.vad.coverage, [{ startMs: 250, endMs: 2880 }])
  assert.equal(result.backgrounds[0]?.digest, digest(v.files.get('background')!))
  await r.restart()
  assert.deepEqual(await analyzeDub(req), result)
  assert.equal(v.tasks.size, 2)
  const sep = await usage(c, result.separation.invocationId, 'separate-voice')
  const vad = await usage(c, result.vad.source.invocationId, 'detect-voice-activity')
  const { tracks } = sep.output as { tracks: { role: string; artifact: Artifact }[] }
  for (const track of tracks) await read(r, c, track.artifact, v.files.get(track.role)!)
  assert.deepEqual(
    tracks.map((t) => t.role),
    ['voice', 'background'],
  )
  assert.equal(tracks.length, 2)
  assert.equal(v.inputs.get('detect-voice-activity'), sample.digest)
  assert.equal(v.inputs.get('separate-voice'), sample.digest)
  return { req, sep, vad }
}
async function videoDepth(c: Connection, r: Runtime, v: Vendor) {
  const bytes = clip(false)
  const video = await upload(r, bytes, true)
  const kind = 'video-depth'
  const order = {
    purpose: 'vision.depth',
    profileKey: profile(kind),
    idempotencyKey: 'mk-video',
    expectedModel: { modelId: kind, configVersion: 1 },
    parameters: {},
    input: {
      mediaTool: {
        kind,
        sample: video.sample,
        width: 480,
        height: 270,
        durationMs: 3000,
        frameCount: 90,
        fpsNumerator: 30,
        fpsDenominator: 1,
      },
    },
  }
  const reply = await c.model.submitInvocation(c.caller, order, randomUUID())
  assert.equal(reply.replayed, false)
  assert.ok(['pending', 'running'].includes(reply.invocation.status))
  const depth = await usage(c, reply.invocation.invocationId, kind)
  assert.equal(
    (depth.output as { artifact: { digest: string } }).artifact.digest,
    digest(v.files.get('depth')!),
  )
  await read(r, c, (depth.output as { artifact: Artifact }).artifact, v.files.get('depth')!)
  assert.equal(v.inputs.get(kind), video.sample.digest)
  const replay = await c.model.submitInvocation(c.caller, order, randomUUID())
  assert.equal(replay.invocation.invocationId, depth.invocationId)
  assert.equal(replay.replayed, true)
  assert.equal(v.tasks.size, 3)
  const job = await depthJob(r, video, bytes.length)
  const canvas = await usage(c, job, kind)
  await read(r, c, (canvas.output as { artifact: Artifact }).artifact, v.files.get('depth')!)
  return { canvas, depth }
}
test('MP-DEPTH / MP-VAD 本机平台回环', { timeout: 230000 }, async (t) => {
  const v = await vendor(t)
  const r = await loop(t, v.origin, v.secret)
  v.connect(r.origin)
  const c = await connect(t, r)
  const { req, sep, vad } = await dub(c, r, v)
  const { canvas, depth } = await videoDepth(c, r, v)
  assert.ok(!JSON.stringify([sep, vad, depth, canvas]).includes(v.secret))
  await denied(c, r, req, depth.invocationId)
  assert.deepEqual(
    [...v.tasks.values()],
    ['separate-voice', 'detect-voice-activity', 'video-depth', 'video-depth'],
  )
  assert.deepEqual(v.downloads, new Set(['voice', 'background', 'depth']))
  assert.equal(v.tasks.size, 4)
  assert.deepEqual(v.issues, [])
  await balances(r, [sep.usageId, vad.usageId, depth.usageId, canvas.usageId])
})
