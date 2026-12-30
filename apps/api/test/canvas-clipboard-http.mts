import assert from 'node:assert/strict'
import { after, before, test, describe } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createActiveAccount, createWorkspace, grantEntitlement } from './support/permissions-http-flow.mts'
import { startCanvasApiHarness, type CanvasApiHarness } from './support/canvas-http-setup.mts'
import { canvasesPath, createCanvas } from './support/canvas-http-client.mts'

import { connectGeneratedClient } from '@optisensus/database'
import { canvasFixtureDocument } from './support/canvas-http-fixture.mts'
import {
  saveCanvasDocument,
  canvasOf,
  openCanvas,
  deleteCanvas,
  type CanvasProjectView,
} from './support/canvas-http-client.mts'
import {
  acceptInvitation,
  inviteMember,
  updateMemberRole,
  removeMember,
} from './support/permissions-http-flow.mts'
import { importArchive } from './support/canvas-archive-http.mts'
import { canvasArchive } from './support/canvas-archive-fixture.mts'

let harness: CanvasApiHarness
let ctx: FlowContext

async function createGroup(context: FlowContext, label: string): Promise<SyntheticGroup> {
  const account = await createActiveAccount(context, `ic-clip-${label}@example.test`, `IC clip ${label}`)
  const workspaceId = await createWorkspace(context, `IC clip ${label}`, account.email)
  const namespace = await grantEntitlement(context, account.cookie, workspaceId, 'ic')
  return { account, workspaceId, namespace, workbench: 'ic' }
}

void describe('IC-CLIPBOARD-CROSS', () => {
  before(async () => {
    harness = await startCanvasApiHarness({ withPlatform: true })
    ctx = harness.ctx
  })

  after(async () => {
    await harness.stop()
  })

  function send(group: SyntheticGroup, action: string, body: Record<string, unknown>) {
    return ctx.client.request(canvasesPath(group) + '/clipboard/' + action, {
      method: 'POST',
      cookie: group.account.cookie,
      body,
    })
  }
  async function copy(group: SyntheticGroup, source: CanvasProjectView, selectedIds = ['group-1']) {
    const response = await send(group, 'copy', {
      sourceCanvasId: source.id,
      selectedIds,
      sourceVersion: source.version,
    })
    assert.equal(response.status, 200, response.text)
    const { token, expiresAt } = (response.body as { clipboard: { token: string; expiresAt: string } })
      .clipboard
    assert.match(token, /^cbc_[\w-]{43}$/u)
    assert.ok(Math.abs(Date.parse(expiresAt) - Date.now() - 86400000) < 10000)
    return token
  }
  function request(target: CanvasProjectView, token: string) {
    return {
      token,
      targetCanvasId: target.id,
      targetVersion: target.version,
      idempotencyKey: crypto.randomUUID(),
      viewport: { x: 0, y: 0, k: 1, width: 1200, height: 800 },
    }
  }
  async function setup(label: string) {
    const group = await createGroup(ctx, label)
    const doc = canvasFixtureDocument()
    const template = doc.nodes[4]!
    doc.nodes = [
      ...Array.from({ length: 4 }, (_, i) => ({
        ...template,
        id: 'n' + i,
        position: { x: 100 * i, y: 100 },
        metadata: {
          ...(i < 3 ? { groupId: 'group-1' } : {}),
          composerContent: '@[node:n0]',
          klingImageNodeIds: ['n0', 'n3'],
          taskId: 'private-task',
          providerApiKey: 'private-key',
          errorStack: 'private-stack',
          previewUrl: 'https://test.invalid/?signature=private-url',
        },
      })),
      doc.nodes[5]!,
    ]
    doc.edges = [0, 1, 2].map((i) => ({
      id: 'e' + i,
      fromNodeId: 'n' + i,
      toNodeId: 'n' + (i + 1),
      fromPortId: 'out',
      toPortId: 'in',
    }))
    doc.media = []
    const source = await createCanvas(ctx, group, { name: '源', document: doc })
    const target = await createCanvas(ctx, group, { name: '目标' })
    return { group, source, target }
  }
  test('IC-CLIPBOARD-CROSS 24 小时快照，组、内部引用、并发幂等与 CAS', async (t) => {
    const { group, source, target } = await setup('copy')
    const token = await copy(group, source)
    const db = await connectGeneratedClient('business', harness.adminDatabaseUrl)
    t.after(() => db.$disconnect())
    const row = await db.canvasClipboardSnapshot.findFirst({ where: { sourceCanvasId: source.id } })
    assert.ok(row)
    assert.doesNotMatch(JSON.stringify(row), /private-|cbc_/u)
    const body = request(target, token)
    const results = await Promise.all([send(group, 'paste', body), send(group, 'paste', body)])
    for (const r of results) assert.equal(r.status, 200, r.text + ctx.output().slice(-900))
    assert.deepEqual(
      results.map((r) => (r.body as { replayed: boolean }).replayed).sort((a, b) => Number(a) - Number(b)),
      [false, true],
    )
    const saved = canvasOf(results[0]!)
    assert.deepEqual(saved, canvasOf(results[1]!))
    const { nodes, edges } = saved.document
    assert.equal(nodes.length, 4)
    assert.equal(edges.length, 2)
    assert.equal(nodes[1]!.metadata.groupId, nodes[3]!.id)
    assert.equal(nodes[1]!.metadata.composerContent, '@[node:' + nodes[0]!.id + ']')
    assert.deepEqual(nodes[1]!.metadata.klingImageNodeIds, [nodes[0]!.id])
    assert.equal(nodes[1]!.position.x - nodes[0]!.position.x, 100)
    assert.equal((await send(group, 'paste', { ...body, targetVersion: 2 })).status, 409)
    const race = await Promise.all([
      send(group, 'paste', request(saved, token)),
      send(group, 'paste', request(saved, token)),
    ])
    assert.deepEqual(
      race.map((r) => r.status).sort((a, b) => a - b),
      [200, 412],
    )
    assert.equal((await openCanvas(ctx, group, target.id)).document.nodes.length, 8)
    assert.deepEqual(await openCanvas(ctx, group, source.id), source)
    await db.canvasClipboardSnapshot.updateMany({
      where: { id: row.id },
      data: { createdAt: new Date(Date.now() - 5000), expiresAt: new Date(Date.now() - 1000) },
    })
    assert.equal((await send(group, 'paste', body)).status, 410)
    assert.equal(await db.canvasClipboardSnapshot.count({ where: { id: row.id } }), 0)
    assert.equal(await db.canvasClipboardPaste.count({ where: { snapshotId: row.id } }), 0)
  })
  test('IC-CLIPBOARD-CROSS 伪造、跨账号、跨空间、撤权和删除来源均不写目标', async () => {
    const { group, source, target } = await setup('deny')
    const token = await copy(group, source)
    assert.equal(
      (await send(group, 'copy', { sourceCanvasId: source.id, sourceVersion: 2, selectedIds: ['n0'] }))
        .status,
      412,
    )
    const upload = await send(group, 'copy', {
      sourceCanvasId: source.id,
      sourceVersion: 1,
      selectedIds: ['n0'],
      nodes: source.document.nodes,
    })
    assert.ok([400, 403].includes(upload.status))
    const body = request(target, token)
    assert.equal((await send(group, 'paste', { ...body, token: 'cbc_' + 'x'.repeat(43) })).status, 404)
    const account = await createActiveAccount(ctx, 'ic-guest@example.test', 'Guest')
    await acceptInvitation(
      ctx,
      account.cookie,
      await inviteMember(ctx, group.account.cookie, group.workspaceId, account.email, 'member'),
    )
    const guest = { ...group, account }
    assert.equal((await send(guest, 'paste', body)).status, 404)
    const other = await createWorkspace(ctx, '其他空间', group.account.email)
    await grantEntitlement(ctx, group.account.cookie, other, 'ic')
    const away = { ...group, workspaceId: other }
    const remote = await createCanvas(ctx, away, { name: '其他空间目标' })
    assert.equal((await send(away, 'paste', request(remote, token))).status, 404)
    const own = await copy(guest, source)
    await updateMemberRole(ctx, group.account.cookie, group.workspaceId, account.userId, 'viewer')
    assert.equal((await send(guest, 'paste', request(target, own))).status, 403)
    await removeMember(ctx, group.account.cookie, group.workspaceId, account.userId)
    assert.equal((await send(guest, 'paste', request(target, own))).status, 403)
    await deleteCanvas(ctx, group, { canvasId: source.id, expectedVersion: source.version })
    assert.equal((await send(group, 'paste', body)).status, 410)
    assert.deepEqual(await openCanvas(ctx, group, target.id), target)
    const db = await connectGeneratedClient('business', harness.adminDatabaseUrl)
    try {
      for (const table of [db.businessTask, db.budgetReservation, db.ledgerEntry]) {
        assert.equal(await table.count({ where: { workspaceId: group.workspaceId } }), 0)
      }
    } finally {
      await db.$disconnect()
    }
  })
  test('IC-CLIPBOARD-CROSS 归档素材固定版本，失效后待重选', async () => {
    const group = await createGroup(ctx, 'media')
    const imported = await importArchive(ctx, group, canvasArchive())
    const source = await openCanvas(ctx, group, imported.canvases[0]!.id)
    const target = await createCanvas(ctx, group, { name: '媒体目标' })
    const token = await copy(group, source, ['video-1'])
    const r = await send(group, 'paste', request(target, token))
    assert.equal(r.status, 200, r.text + ctx.output().slice(-800))
    const saved = canvasOf(r)
    assert.equal(saved.document.media.length, 1)
    const db = await connectGeneratedClient('business', harness.adminDatabaseUrl)
    try {
      const ref = await db.assetReference.findFirst({ where: { projectId: target.id } })
      assert.ok(ref)
      const raceTarget = await createCanvas(ctx, group, { name: '并发目标' })
      const platform = harness.platform!
      const keep = platform.activeHolds(String(ref.platformVersionId))
      const gate = platform.pauseNextHold()
      const pending = send(group, 'paste', request(raceTarget, token))
      try {
        await Promise.race([gate.started, pending.then((r) => assert.fail('未到持有 ' + r.status))])
        await saveCanvasDocument(ctx, group, {
          canvasId: raceTarget.id,
          expectedVersion: raceTarget.version,
          document: raceTarget.document,
        })
      } finally {
        gate.release()
      }
      assert.equal((await pending).status, 412)
      assert.deepEqual(platform.activeHolds(String(ref.platformVersionId)), keep)
      assert.equal(await db.assetReference.count({ where: { projectId: raceTarget.id } }), 0)
      assert.equal((await openCanvas(ctx, group, raceTarget.id)).document.nodes.length, 0)
      const assetId = ref.assetId
      await db.asset.updateMany({ where: { id: assetId }, data: { currentVersionLinkId: 'replacement' } })
      const changed = canvasOf(
        await send(group, 'paste', request(await openCanvas(ctx, group, raceTarget.id), token)),
      )
      assert.equal(changed.document.nodes[0]!.metadata.assetState, 'needs_reselect')
      assert.equal(changed.document.media.length, 0)
      assert.equal(await db.assetReference.count({ where: { projectId: raceTarget.id } }), 0)
      await db.asset.updateMany({ where: { id: assetId }, data: { currentVersionLinkId: ref.versionLinkId } })
      assert.ok(harness.platform!.markPendingDelete(String(ref.platformVersionId)))
      const retry = canvasOf(await send(group, 'paste', request(saved, token)))
      assert.equal(retry.document.nodes[1]!.metadata.assetState, 'needs_reselect')
      assert.equal(retry.document.nodes[1]!.metadata.storageKey, undefined)
      assert.equal(retry.document.media.length, 1)
    } finally {
      await db.$disconnect()
    }
  })
})
