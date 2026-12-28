import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  failAssistantOutbox,
  expireAssistantLease,
} from '../../../../infrastructure/database/support/ic011-assistant-resource-probe.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { insertIc011AssetOutbox } from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { canvasOf, createCanvas } from './canvas-http-client.mts'
import { syntheticPng, type IcWorkspace, type PersonalAssetEntryView } from './personal-assets-http-setup.mts'
import { bindingOf } from './personal-assets-http-canvas-shared.mts'
import { fixture, type Fixture } from './personal-assets-http-assistant-fixture.mts'

type Action = Awaited<ReturnType<Fixture['propose']>>['undo']
type Deleted = Awaited<ReturnType<typeof releaseNode>>

async function receiptRollback(fx: Fixture, run: Action) {
  const drop = await fx.receiptFailure()
  try {
    const failed = await run()
    assert.ok(failed.status >= 500, failed.text)
  } finally {
    await drop()
  }
}

async function releaseNode(fx: Fixture, image: PersonalAssetEntryView, legacy = false) {
  const canvas = await fx.imported(image, legacy ? '助手撤销释放' : '助手确认释放')
  const node = canvas.document.nodes[0]!
  const ref = bindingOf(node)
  const { platform } = fx
  const initial = platform.activeHolds(ref.versionId)
  assert.equal(initial.length, 1)
  const holder = initial[0]!
  assert.match(holder, new RegExp(`^canvas-personal:${canvas.id}:${node.id}:[0-9a-f]{8}$`))
  const personalId = (await fx.refs(image))[0]!.id
  assert.ok(platform.isHeld(image.assetVersionId!, 'personal-ref:' + personalId))
  const change = await fx.deleteNode(canvas, legacy)
  const run = legacy ? change.undo : change.confirm
  const receipt = (await fx.list()).receipt
  await receiptRollback(fx, run)
  assert.deepEqual(await fx.open(canvas.id), canvas)
  assert.deepEqual((await fx.list()).receipt, receipt)
  assert.equal((await fx.refs(image)).length, 1)
  assert.equal(await fx.project(canvas.id, ref), 'active')
  assert.ok(platform.isHeld(ref.versionId, holder))
  assert.deepEqual(await fx.pending(), [])
  const removed = canvasOf(await run())
  assert.equal(removed.version, canvas.version + 1)
  assert.equal(removed.document.nodes.length, 0)
  assert.equal(await fx.project(canvas.id, ref), 'released')
  assert.equal((await fx.refs(image)).length, 0)
  assert.equal(platform.isHeld(ref.versionId, holder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, 'personal-ref:' + personalId), false)
  assert.deepEqual(await fx.pending(), [])
  assert.doesNotMatch(
    (await change.detail()).text,
    /releasedResources|holderId|outboxId|generation|personal-ref:/u,
  )
  return { canvas, change, holder, ref, removed, personalId, image }
}

async function verifyRollback(fx: Fixture, deleted: Deleted) {
  const { ref, canvas, image, removed, personalId } = deleted
  assert.deepEqual(await fx.open(canvas.id), removed)
  assert.equal(await fx.project(canvas.id, ref), 'released')
  assert.equal((await fx.ref(personalId))?.state, 'released')
  assert.deepEqual(fx.platform.activeHolds(ref.versionId), [])
  assert.deepEqual(fx.platform.activeHolds(image.assetVersionId!), ['personal-entry:' + image.id])
  assert.deepEqual(await fx.pending(), [])
}

async function outboxRollback(fx: Fixture, deleted: Deleted) {
  for (const stage of ['reserve', 'commit'] as const) {
    const drop = await failAssistantOutbox(fx.adminUrl, fx.group.workspaceId, stage)
    try {
      const result = await deleted.change.undo()
      assert.ok(result.status >= 500, result.text)
    } finally {
      await drop()
    }
    await verifyRollback(fx, deleted)
  }
}

async function lostLease(fx: Fixture, deleted: Deleted, failRelease = false) {
  const gate = fx.platform.pauseNextHold()
  const pending = deleted.change.undo()
  await gate.started
  try {
    const [outbox] = await fx.pending()
    assert.ok(outbox)
    await expireAssistantLease(fx.adminUrl, outbox.id)
    await fx.drain(outbox.id)
    if (failRelease) fx.platform.failNext('release')
    assert.equal(fx.platform.isHeld(outbox.platformVersionId, outbox.holderId), false)
    assert.deepEqual(await fx.pending(), [])
  } finally {
    gate.release()
  }
  const response = await pending
  assert.equal(response.status, 409, response.text)
  if (failRelease) {
    const [retry] = await fx.pending()
    assert.ok(retry)
    assert.ok(fx.platform.isHeld(retry.platformVersionId, retry.holderId))
    await fx.drain(retry.id)
  }
  await verifyRollback(fx, deleted)
}

async function restoreRelease(fx: Fixture, deleted: Deleted) {
  const { canvas, change, holder, ref, personalId, image, removed } = deleted
  const receipt = (await fx.list()).receipt
  fx.platform.failNext('hold')
  const failed = await change.undo()
  assert.equal(failed.status, 503, failed.text)
  await verifyRollback(fx, deleted)
  await receiptRollback(fx, change.undo)
  await verifyRollback(fx, deleted)
  assert.deepEqual((await fx.list()).receipt, receipt)
  const gate = fx.platform.pauseNextHold()
  const first = change.undo()
  await gate.started
  let second
  try {
    const rows = await fx.pending()
    assert.ok(rows.length > 0 && rows.every((row) => row.leaseOwner?.startsWith('canvas-assistant:')))
    second = await change.undo()
  } finally {
    gate.release()
  }
  const loser = await first
  assert.equal(loser.status, 409, loser.text)
  const restored = canvasOf(second)
  assert.deepEqual(restored.document, canvas.document)
  assert.equal(restored.version, removed.version + 1)
  assert.equal(await fx.project(canvas.id, ref), 'active')
  assert.equal((await fx.refs(image)).length, 1)
  const privateRef = await fx.ref(personalId)
  assert.ok(privateRef)
  assert.equal(privateRef.generation, 2)
  assert.equal(privateRef.state, 'active')
  assert.notEqual(privateRef.holderId, 'personal-ref:' + personalId)
  assert.deepEqual(
    fx.platform.activeHolds(image.assetVersionId!).sort(),
    ['personal-entry:' + image.id, privateRef.holderId].sort(),
  )
  assert.equal(fx.platform.isHeld(ref.versionId, holder), false)
  assert.equal(fx.platform.activeHolds(ref.versionId).length, 1)
  assert.deepEqual(await fx.pending(), [])
  const { revision, digest, entryCount } = (await fx.list()).receipt
  assert.equal(revision, receipt.revision + 1)
  assert.deepEqual(await fx.stored(), { revision, digest, entryCount })
  assert.deepEqual((await fx.preview(restored)).bytes, syntheticPng(83, 240))
}

async function invalidNewBinding(fx: Fixture) {
  const entry = await fx.addImage(90)
  const original = await fx.imported(entry, '不允许跨画布伪造引用')
  const other = await createCanvas(fx.ctx, fx.group, { name: '助手引用隔离' })
  const originalNode = original.document.nodes[0]!
  const ref = bindingOf(originalNode)
  const badVersions = [
    originalNode.metadata,
    { assetReference: { assetId: ref.assetId, versionId: randomUUID() } },
    { sourceAssetReference: { ...ref, versionLinkId: randomUUID() } },
    { importRequestId: randomUUID() },
    { assetReference: { referenceId: ref.referenceId } },
  ]
  for (const metadata of badVersions) {
    const after = { ...original.document, nodes: [{ ...originalNode, metadata }] }
    const change = await fx.propose(other, after)
    const response = await change.confirm()
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(await fx.open(other.id), other)
    assert.deepEqual(await fx.pending(), [])
  }
}

async function deletedEntry(fx: Fixture) {
  const entry = await fx.addImage(92)
  const canvas = await fx.imported(entry, '已删除个人条目')
  const change = await fx.deleteNode(canvas)
  const ref = bindingOf(canvas.document.nodes[0]!)
  canvasOf(await change.confirm())
  const deleted = await fx.personal('/entries/' + entry.id + '/delete')
  assert.equal(deleted.status, 200, deleted.text)
  const before = (await fx.list()).receipt
  const restored = canvasOf(await change.undo())
  assert.equal(await fx.project(canvas.id, ref), 'active')
  assert.deepEqual((await fx.preview(restored)).bytes, syntheticPng(92, 240))
  assert.deepEqual((await fx.list()).receipt, before)
  assert.deepEqual(fx.platform.activeHolds(entry.assetVersionId!), [])
  assert.deepEqual(await fx.pending(), [])
}

async function textRestore(fx: Fixture) {
  const created = await fx.personal('/entries', { kind: 'text', title: '助手撤销文本', content: '独立文本' })
  assert.equal(created.status, 201, created.text)
  const { entry } = created.body as { entry: PersonalAssetEntryView }
  const canvas = await fx.imported(entry, '文本撤销')
  const id = (await fx.refs(entry))[0]!.id
  const count = fx.platform.holdEvents.length
  const change = await fx.deleteNode(canvas)
  canvasOf(await change.confirm())
  assert.deepEqual(await fx.refs(entry), [])
  const restored = canvasOf(await change.undo())
  assert.deepEqual(restored.document, canvas.document)
  assert.equal((await fx.refs(entry))[0]?.id, id)
  assert.equal((await fx.ref(id))?.generation, 2)
  assert.equal(fx.platform.holdEvents.length, count)
  assert.deepEqual(await fx.pending(), [])
}

async function replaceBinding(fx: Fixture) {
  const previous = await fx.addImage(94)
  const next = await fx.addImage(95)
  const original = await fx.imported(next, '同一节点替换个人素材')
  const node = original.document.nodes[0]!
  const empty = await fx.save(original, { ...original.document, nodes: [], media: [] })
  const replaced = await fx.save(
    empty,
    { ...empty.document, nodes: [{ ...node, metadata: {} }] },
    previous.id,
  )
  const ref = bindingOf(replaced.document.nodes[0]!)
  const target = bindingOf(node)
  // Old proposals can omit default ports, which parseCanvasDocument reconstructs.
  const legacy = structuredClone(original.document)
  Reflect.deleteProperty(legacy.nodes[0]!, 'ports')
  const change = await fx.propose(replaced, legacy)
  const switched = canvasOf(await change.confirm())
  assert.equal(await fx.project(original.id, ref), 'released')
  assert.equal(await fx.project(original.id, target), 'active')
  assert.deepEqual(await fx.refs(previous), [])
  assert.equal((await fx.refs(next)).length, 1)
  assert.deepEqual((await fx.preview(switched)).bytes, syntheticPng(95, 240))
  const restored = canvasOf(await change.undo())
  assert.equal(await fx.project(original.id, ref), 'active')
  assert.equal(await fx.project(original.id, target), 'released')
  assert.equal((await fx.refs(previous)).length, 1)
  assert.deepEqual(await fx.refs(next), [])
  assert.deepEqual((await fx.preview(restored)).bytes, syntheticPng(94, 240))
  assert.deepEqual(await fx.pending(), [])
}

async function collaborator(fx: Fixture) {
  const { ctx, group } = fx
  const member = await createActiveAccount(ctx, 'ic011-assistant-collab@example.test', '画布助手协作者')
  const invite = await inviteMember(ctx, group.account.cookie, group.workspaceId, member.email, 'member')
  await acceptInvitation(ctx, member.cookie, invite)
  return fixture(ctx, fx.env, { ...group, account: member })
}

async function sharedOwner(fx: Fixture) {
  const author = await collaborator(fx)
  const image = await fx.addImage(97)
  const canvas = await fx.imported(image, '协作撤销')
  const [primary] = await fx.refs(image)
  assert.ok(primary)
  const sibling = await fx.imported(image, '同来源另一画布')
  const other = (await fx.refs(image)).find((r) => r.id !== primary.id)
  assert.ok(other)
  const privateReceipt = (await author.list()).receipt
  const change = await author.deleteNode(canvas)
  assert.equal((await change.confirm(fx.group.account.cookie)).status, 404)
  fx.platform.failNext('release')
  canvasOf(await change.confirm())
  const [pending] = await fx.pending()
  assert.ok(pending)
  assert.ok(fx.platform.isHeld(pending.platformVersionId, pending.holderId))
  assert.deepEqual(await fx.refs(image), [other])
  assert.equal((await change.undo(fx.group.account.cookie)).status, 404)
  const before = (await fx.list()).receipt
  const result = await change.undo()
  assert.doesNotMatch(result.text, /personal-ref:|releasedResources|holderId|outboxId/u)
  const restored = canvasOf(result)
  assert.equal((await fx.list()).receipt.revision, before.revision + 1)
  assert.deepEqual((await author.list()).receipt, privateReceipt)
  assert.equal(fx.platform.isHeld(pending.platformVersionId, pending.holderId), false)
  assert.deepEqual(await fx.pending(), [])
  const renewed = await fx.ref(primary.id)
  assert.equal(renewed?.generation, 2)
  assert.equal(renewed?.state, 'active')
  assert.ok(renewed)
  const id = 'out_' + randomUUID()
  await insertIc011AssetOutbox(fx.adminUrl, {
    id,
    workspaceId: fx.group.workspaceId,
    ownerNamespace: fx.group.namespace,
    platformVersionId: image.assetVersionId!,
    holderId: 'personal-ref:' + primary.id,
  })
  await fx.drain(id)
  assert.deepEqual(await fx.pending(), [])
  assert.deepEqual(
    fx.platform.activeHolds(image.assetVersionId!).sort(),
    ['personal-entry:' + image.id, 'personal-ref:' + other.id, renewed.holderId].sort(),
  )
  assert.equal((await fx.ref(other.id))?.generation, 1)
  assert.deepEqual((await author.preview(restored)).bytes, syntheticPng(97, 240))
  assert.deepEqual((await fx.preview(sibling)).bytes, syntheticPng(97, 240))
  await revokedDuringHold(fx, author)
}

async function revokedDuringHold(fx: Fixture, author: Fixture) {
  const image = await fx.addImage(99)
  const canvas = await fx.imported(image, '恢复等待期间降为只读')
  const ref = bindingOf(canvas.document.nodes[0]!)
  const change = await author.deleteNode(canvas)
  const removed = canvasOf(await change.confirm())
  const before = (await fx.list()).receipt
  const gate = fx.platform.pauseNextHold()
  const undo = change.undo()
  await gate.started
  try {
    const path = '/v1/workspaces/' + fx.group.workspaceId + '/members/' + author.group.account.userId
    const result = await fx.ctx.client.request(path, {
      method: 'PATCH',
      cookie: fx.group.account.cookie,
      body: { role: 'viewer' },
    })
    assert.equal(result.status, 200, result.text)
  } finally {
    gate.release()
  }
  const denied = await undo
  assert.equal(denied.status, 403, denied.text)
  assert.deepEqual(await fx.open(canvas.id), removed)
  assert.deepEqual((await fx.list()).receipt, before)
  assert.deepEqual(fx.platform.activeHolds(ref.versionId), [])
  assert.deepEqual(fx.platform.activeHolds(image.assetVersionId!), ['personal-entry:' + image.id])
  assert.deepEqual(await fx.pending(), [])
}

async function concurrentSave(fx: Fixture) {
  const image = await fx.addImage(98)
  const canvas = await fx.imported(image, '撤销等待时继续保存')
  const ref = bindingOf(canvas.document.nodes[0]!)
  const change = await fx.deleteNode(canvas)
  const removed = canvasOf(await change.confirm())
  const gate = fx.platform.pauseNextHold()
  const undo = change.undo()
  await gate.started
  let saved
  try {
    saved = await fx.save(removed, { ...removed.document, showImageInfo: !removed.document.showImageInfo })
  } finally {
    gate.release()
  }
  assert.equal((await undo).status, 409)
  assert.deepEqual(await fx.open(canvas.id), saved)
  assert.deepEqual(await fx.refs(image), [])
  assert.deepEqual(fx.platform.activeHolds(ref.versionId), [])
  assert.deepEqual(fx.platform.activeHolds(image.assetVersionId!), ['personal-entry:' + image.id])
  assert.deepEqual(await fx.pending(), [])
}

export async function runAssistantResourceReleaseScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const fx = fixture(ctx, env, workspace)
  const image = await fx.addImage(83)
  const deleted = await releaseNode(fx, image)
  await releaseNode(fx, image, true)
  await outboxRollback(fx, deleted)
  await lostLease(fx, deleted)
  await lostLease(fx, deleted, true)
  await restoreRelease(fx, deleted)
  await invalidNewBinding(fx)
  await textRestore(fx)
  await deletedEntry(fx)
  await replaceBinding(fx)
  await sharedOwner(fx)
  await concurrentSave(fx)
}
