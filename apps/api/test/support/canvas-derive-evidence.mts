import type { TestContext } from 'node:test'
import { renewPlatformWriteGrant } from '../../src/asset-preview-write-platform.ts'
import { createEmptyCanvasDocument } from '../../src/canvas/index.ts'
import { canvasFixtureDocument } from './canvas-http-fixture.mts'
import { previewContext, syntheticVideo } from './preview-http-flow.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import { makeWav } from './popost-fixtures.mts'
import { createCanvas } from './canvas-http-client.mts'
import { exportArchive, importArchive } from './canvas-archive-http.mts'
import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup, type SyntheticGroup } from './projects-http-flow.mts'
import { canvasArchive, canvasArchiveDigests } from './canvas-archive-fixture.mts'

export async function archiveSource(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
  hasAudio = true,
) {
  const actor = await createSyntheticGroup(ctx, label, 'ic')
  const offset = env.platform.holdEvents.length
  const { canvases } = await importArchive(ctx, actor, canvasArchive())
  const canvas = canvases[0]!
  const sim = env.simulator!
  const versionId = env.platform.holdEvents
    .slice(offset)
    .map((event) => event.versionId)
    .find((id) => env.platform.version(id)?.sha256 === canvasArchiveDigests['video:one'])
  assert.ok(versionId)
  sim.setProbe(versionId, {
    durationPts: 3000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    firstPts: 237,
    width: 480,
    height: 270,
    hasAudio,
    videoCodec: 'h264',
  })
  return { actor, canvas, sim, versionId }
}

export async function verifyTask(
  env: ApiHttpTestEnvironment,
  actor: SyntheticGroup,
  projectId: string,
  requestId: string,
  expected: 'succeeded' | 'failed' = 'succeeded',
) {
  const { connectTaskDatabase } = (await import(
    new URL('../../dist/task-store.js', import.meta.url).href
  )) as typeof import('../../src/task-store.ts')
  const store = await connectTaskDatabase(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  try {
    const { workspaceId, namespace: ownerNamespace, workbench } = actor
    const scope = { workspaceId, ownerNamespace, workbench, projectId }
    const id = await store.findIntent(scope, 'canvas.derive', requestId)
    assert.ok(id)
    const task = await store.findTask(scope, id)
    assert.ok(task?.executionId)
    assert.equal(task.status, expected)
    assert.equal(task.executionStatus, 'succeeded')
    assert.ok(task.terminalAt)
    const execution = env.simulator!.executionOf(task.executionId)!
    assert.equal(task.usageId, execution.usageId)
    assert.equal(execution.idempotencyKey, id)
    assert.equal(env.simulator!.submissionsFor(id).length, 1)
    const events = await store.transaction((tx) => tx.listEvents(scope, id, 0))
    assert.doesNotMatch(JSON.stringify({ task, events }), /https?:|sig=|Bearer |privateKey/iu)
    const transfers = events.filter((event) => event.type === 'canvas.derive.transfer')
    assert.ok(transfers.length)
    const writes = transfers.map((event) => (event.payload as { writeId: string }).writeId)
    assert.deepEqual([...new Set(writes)], [execution.output?.objectVersion])
    return transfers.length
  } finally {
    await store.disconnect()
  }
}

export async function uploaded(
  env: ApiHttpTestEnvironment,
  label: string,
  category: 'audio' | 'video' = 'video',
) {
  const ctx = previewContext(env)
  const actor = await createSyntheticGroup(ctx, label, 'ic')
  const project = await createNamedProject(ctx, actor, label)
  const video = category === 'video'
  const asset = await uploadNewAsset(ctx, actor, project, {
    fileName: video ? 'original.mp4' : 'original.wav',
    name: label,
    category,
    purpose: 'source',
    bytes: video ? syntheticVideo(1) : makeWav({ seconds: 3 }),
    contentType: video ? 'video/mp4' : 'audio/wav',
  })
  const simulator = env.simulator!
  simulator.setProbe(asset.version.versionId, {
    hasAudio: true,
    durationPts: 3000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    ...(video ? { videoCodec: 'h264', width: 480, height: 270 } : {}),
  })
  const fixture = canvasFixtureDocument()
  const document = createEmptyCanvasDocument()
  const node = fixture.nodes.find((n) => n.id === category + '-1')!
  const media = fixture.media.find((m) => m.storageKey === node.metadata.storageKey)!
  media.sha256 = asset.sha256
  media.bytes = asset.bytes.length
  node.metadata.bytes = media.bytes
  const reference = {
    assetId: asset.asset.id,
    referenceId: asset.reference.id,
    versionId: asset.version.versionId,
  }

  delete node.metadata.groupId
  node.metadata.assetReference = reference
  document.nodes.push(node)
  document.media.push(media)
  return { actor, simulator, node, document, reference }
}

export async function boundArchive(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label = 'derive-bound',
) {
  const { actor, simulator, document, reference } = await uploaded(env, label)
  const original = await createCanvas(ctx, actor, { name: '带引用', document })
  const archive = await exportArchive(ctx, actor, original.id)
  assert.equal(archive.status, 200)
  const imported = await importArchive(ctx, actor, archive.bytes)
  const canvas = imported.canvases[0]!
  const ref = canvas.document.nodes[0]!.metadata.assetReference as { versionId: string; referenceId: string }
  assert.notEqual(ref.referenceId, reference.referenceId)
  simulator.setProbe(ref.versionId, {
    hasAudio: true,
    durationPts: 270000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90000,
    firstPts: 7200,
    width: 320,
    height: 180,
    videoCodec: 'h264',
  })
  return { actor, canvas, sim: simulator, versionId: ref.versionId }
}

export function renewalScenario() {
  const previous = { grantId: 'old', writeId: 'write-1', maxBytes: 1024, contentType: 'audio/wav' }
  const caller = { actorId: 'user', ownerNamespace: 'workspace' }
  const next = {
    ...previous,
    grantId: 'new',
    method: 'PUT',
    url: 'https://platform.test/v1/cos/grants/new?sig=synthetic',
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
  }
  function renew(change: Record<string, unknown>) {
    return renewPlatformWriteGrant(
      {
        async request(method, path, actor, body) {
          assert.equal(method, 'POST')
          assert.equal(path, '/v1/storage/grants/old/renew')
          assert.deepEqual(actor, caller)
          assert.deepEqual(body, {})
          return { grant: { ...next, ...change } }
        },
      },
      caller,
      previous,
    )
  }
  const invalid = [
    { grantId: 'old' },
    { writeId: 'other' },
    { maxBytes: 2048 },
    { contentType: 'video/mp4' },
    { expiresAt: '1970-01-01T00:00:00Z' },
    { url: 'https://platform.test/v1/cos/grants/wrong' },
    { url: 'file:///v1/cos/grants/new' },
    { url: 'https://user@platform.test/v1/cos/grants/new' },
  ]
  return { renew, next, invalid }
}

export async function trimScenario(t: TestContext, env: ApiHttpTestEnvironment, ctx: PermissionContext) {
  const { actor, canvas, sim, versionId } = await archiveSource(env, ctx, 'trim')
  const disableGrants = env.platform.enableDeriveGrants(versionId)
  t.after(disableGrants)
  const audioId = env.platform.holdEvents
    .map((e) => e.versionId)
    .reverse()
    .find((id) => env.platform.version(id)?.sha256 === canvasArchiveDigests['audio:two'])
  assert.ok(audioId)
  const disableAudio = env.platform.enableDeriveGrants(audioId)
  t.after(disableAudio)
  sim.setProbe(audioId, {
    durationPts: 144000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 48000,
    hasAudio: true,
  })
  const first = { startMs: 0, endMs: 500 }
  const last = { startMs: 2500, endMs: 3000 }
  sim.setDeriveFixture(versionId, {
    output: { format: 'mp4', ...first },
    bytes: Buffer.from('video first 500 ms'),
  })
  sim.setDeriveFixture(audioId, {
    output: { format: 'wav', ...last },
    bytes: Buffer.from('audio last 500 ms'),
  })
  return { actor, canvas, first, last, disableAudio, disableGrants }
}

export async function revokeDuringHold(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  actor: SyntheticGroup,
  send: () => Promise<{ status: number }>,
) {
  const gate = env.platform.pauseNextHold()
  const pending = send()
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未到持有阶段 ' + r.status))])
    const revoked = await ctx.client.request('/v1/workspaces/' + actor.workspaceId + '/entitlements/ic', {
      method: 'DELETE',
      cookie: actor.account.cookie,
    })
    assert.equal(revoked.status, 200)
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 403)
}

export function invalidRequests(extract: Record<string, unknown>, workspaceId: string) {
  const trim = { ...extract, operation: 'video-trim', startMs: 0, endMs: 500 }
  return [
    { ...extract, requestId: 'bad' },
    { ...extract, requestId: '00000000-0000-1000-8000-000000000000' },
    { ...extract, workspaceId },
    { ...extract, sourceNodeId: '' },
    { ...extract, expectedVersion: '1' },
    { ...extract, operation: 'frame' },
    { ...extract, startMs: 0 },
    { ...extract, endMs: null },
    { ...extract, operation: 'audio-trim' },
    { ...trim, startMs: -1 },
    { ...trim, endMs: 499 },
    { ...trim, endMs: 500.5 },
    { ...trim, endMs: 2 ** 53 },
    { ...trim, startMs: '0' },
    { ...trim, startMs: 500 },
  ]
}

export function holdExtraction(
  sim: NonNullable<ApiHttpTestEnvironment['simulator']>,
  versionId: string,
  label: string,
) {
  sim.setDeriveFixture(versionId, { output: { format: 'wav' }, bytes: Buffer.from(label), hold: true })
}
