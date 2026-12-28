import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, deleteCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import {
  bindingOf,
  canvasNode,
  codeOf,
  createEntry,
  groupOf,
  hasCanvasPersonalHold,
  listedEntry,
  previewMedia,
  projectReference,
  saveDocument,
  savedCanvas,
  withAssetStore,
  type AssetBinding,
  type Group,
} from './personal-assets-http-canvas-shared.mts'
import { databaseAdminUrl } from '@optisensus/database'
import {
  insertIc011AssetOutbox,
  readIc011AssetOutboxStatus,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import {
  listPersonal,
  requestPersonal,
  syntheticPng,
  type IcWorkspace,
} from './personal-assets-http-setup.mts'

type CollaborationFixture = {
  ownerGroup: Group
  canvas: CanvasProjectView
  textEntryId: string
  textVersionId: string
  imageEntryId: string
  imageVersionId: string
  png: Buffer
  saved: CanvasProjectView
  storedImage: CanvasProjectView['document']['nodes'][number]
  imageBinding: AssetBinding
  ownerImageReferenceId: string
}

async function createCollaborationFixture(
  ctx: FlowContext,
  workspace: IcWorkspace,
): Promise<CollaborationFixture> {
  const ownerGroup = groupOf(workspace)
  const canvas = await createCanvas(ctx, ownerGroup, { name: '协作者共享画布' })
  const text = await createEntry(ctx, workspace, {
    kind: 'text',
    title: '所有者文字素材',
    content: '只插入共享画布节点，不泄露素材条目 ID',
  })
  const png = syntheticPng(63, 230)
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '所有者图片素材',
    fileName: 'owner-shared.png',
    contentType: 'image/png',
    contentBase64: png.toString('base64'),
  })
  const textNode = canvasNode('text', text.title, 80)
  const imageNode = canvasNode('image', image.title, 430)
  const saved = savedCanvas(
    await saveDocument(ctx, {
      group: ownerGroup,
      canvasId: canvas.id,
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [textNode, imageNode] },
      imports: [
        { nodeId: textNode.id, entryId: text.id, requestId: randomUUID() },
        { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
      ],
    }),
  )
  const storedImage = saved.document.nodes.find((node) => node.id === imageNode.id)!
  const ownerImage = (await listedEntry(ctx, ownerGroup, image.id))!
  return {
    ownerGroup,
    canvas,
    textEntryId: text.id,
    textVersionId: text.assetVersionId!,
    imageEntryId: image.id,
    imageVersionId: image.assetVersionId!,
    png,
    saved,
    storedImage,
    imageBinding: bindingOf(storedImage),
    ownerImageReferenceId: ownerImage.references[0]!.id,
  }
}

async function collaborators(
  ctx: FlowContext,
  workspace: IcWorkspace,
): Promise<{ member: Group; viewer: Group }> {
  const member = await createActiveAccount(ctx, 'ic011-canvas-member@example.test', 'IC011 画布协作者')
  const viewer = await createActiveAccount(ctx, 'ic011-canvas-viewer@example.test', 'IC011 画布只读成员')
  const [memberInvite, viewerInvite] = await Promise.all([
    inviteMember(ctx, workspace.account.cookie, workspace.workspaceId, member.email, 'member'),
    inviteMember(ctx, workspace.account.cookie, workspace.workspaceId, viewer.email, 'viewer'),
  ])
  await Promise.all([
    acceptInvitation(ctx, member.cookie, memberInvite),
    acceptInvitation(ctx, viewer.cookie, viewerInvite),
  ])
  return { member: groupOf(workspace, member), viewer: groupOf(workspace, viewer) }
}

async function assertSharedReadAndForbiddenImports(
  ctx: FlowContext,
  fixture: CollaborationFixture,
  member: Group,
  viewer: Group,
): Promise<void> {
  assert.deepEqual(await openCanvas(ctx, member, fixture.canvas.id), fixture.saved)
  assert.deepEqual(await openCanvas(ctx, viewer, fixture.canvas.id), fixture.saved)
  assert.deepEqual((await listPersonal(ctx, member.account.cookie, member.workspaceId)).entries, [])
  assert.deepEqual((await listPersonal(ctx, viewer.account.cookie, viewer.workspaceId)).entries, [])
  for (const group of [member, viewer]) {
    const preview = await previewMedia(ctx, group, fixture.saved, fixture.storedImage.id)
    assert.equal(preview.status, 200, preview.text)
    assert.deepEqual(preview.bytes, fixture.png)
  }
  const crossUserNode = canvasNode('image', '越权导入', 900)
  const crossUser = await saveDocument(ctx, {
    group: member,
    canvasId: fixture.canvas.id,
    expectedVersion: fixture.saved.version,
    document: { ...fixture.saved.document, nodes: [...fixture.saved.document.nodes, crossUserNode] },
    imports: [{ nodeId: crossUserNode.id, entryId: fixture.imageEntryId, requestId: randomUUID() }],
  })
  assert.equal(crossUser.status, 404, crossUser.text)
  assert.equal(codeOf(crossUser), 'PERSONAL_ASSET_NOT_FOUND')
  assert.deepEqual(await openCanvas(ctx, fixture.ownerGroup, fixture.canvas.id), fixture.saved)
  const viewerWrite = await saveDocument(ctx, {
    group: viewer,
    canvasId: fixture.canvas.id,
    expectedVersion: fixture.saved.version,
    document: fixture.saved.document,
  })
  assert.equal(viewerWrite.status, 403, viewerWrite.text)
  assert.equal(codeOf(viewerWrite), 'ROLE_FORBIDDEN')
  assert.deepEqual(await openCanvas(ctx, fixture.ownerGroup, fixture.canvas.id), fixture.saved)
}

async function assertReconciliationIsPrivate(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: CollaborationFixture,
  member: Group,
): Promise<void> {
  const { ownerGroup, imageVersionId, ownerImageReferenceId, imageEntryId } = fixture
  const adminUrl = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const rows = [`personal-ref:${ownerImageReferenceId}`, `personal-entry:${imageEntryId}`].map(
    (holderId) => ({ id: `out_test_active_${randomUUID()}`, holderId }),
  )
  for (const row of rows) {
    assert.equal(env.platform.isHeld(imageVersionId, row.holderId), true)
    const live = await withAssetStore(env, (store) =>
      store.holderIsActive({
        workspaceId: ownerGroup.workspaceId,
        ownerNamespace: ownerGroup.namespace,
        workbench: 'ic',
        platformVersionId: imageVersionId,
        holderId: row.holderId,
      }),
    )
    assert.equal(live, true)
    await insertIc011AssetOutbox(adminUrl, {
      ...row,
      workspaceId: ownerGroup.workspaceId,
      ownerNamespace: ownerGroup.namespace,
      platformVersionId: imageVersionId,
    })
  }
  const reconcile = async (group: Group, expected: number) => {
    const response = await requestPersonal(ctx, group.account.cookie, group.workspaceId, '/reconcile', {
      body: {},
    })
    assert.equal(response.status, 200, response.text)
    for (const row of rows) {
      assert.equal(env.platform.isHeld(imageVersionId, row.holderId), true, row.holderId)
      assert.equal(await readIc011AssetOutboxStatus(adminUrl, row.id), expected ? 'done' : 'pending')
    }
    assert.deepEqual(response.body, { status: 'ok', outbox: { drained: expected, pending: 0 } })
  }
  await reconcile(member, 0)
  await reconcile(ownerGroup, 2)
}

async function assertMemberRemovalReleasesReferences(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: CollaborationFixture,
  member: Group,
): Promise<void> {
  const memberRemovedImage = savedCanvas(
    await saveDocument(ctx, {
      group: member,
      canvasId: fixture.canvas.id,
      expectedVersion: fixture.saved.version,
      document: {
        ...fixture.saved.document,
        nodes: fixture.saved.document.nodes.filter((node) => node.id !== fixture.storedImage.id),
      },
    }),
  )
  assert.equal(memberRemovedImage.version, 3)
  assert.equal(
    env.platform.isHeld(fixture.imageVersionId, `personal-ref:${fixture.ownerImageReferenceId}`),
    false,
  )
  assert.equal(
    hasCanvasPersonalHold(
      env.platform,
      fixture.imageBinding.versionId,
      fixture.canvas.id,
      fixture.storedImage.id,
    ),
    false,
  )
  assert.equal(
    (await projectReference(env, fixture.ownerGroup, fixture.canvas.id, fixture.imageBinding))?.state,
    'released',
  )
  assert.deepEqual((await listedEntry(ctx, fixture.ownerGroup, fixture.imageEntryId))?.references, [])
  const textEntry = await listedEntry(ctx, fixture.ownerGroup, fixture.textEntryId)
  assert.ok(textEntry)
  const textReference = textEntry.references[0]!
  await deleteCanvas(ctx, fixture.ownerGroup, {
    canvasId: fixture.canvas.id,
    expectedVersion: memberRemovedImage.version,
  })
  assert.deepEqual((await listedEntry(ctx, fixture.ownerGroup, fixture.textEntryId))?.references, [])
  assert.equal(env.platform.isHeld(fixture.textVersionId, `personal-ref:${textReference.id}`), false)
}

export async function runCanvasCollaborationScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const fixture = await createCollaborationFixture(ctx, workspace)
  const { member, viewer } = await collaborators(ctx, workspace)
  await assertSharedReadAndForbiddenImports(ctx, fixture, member, viewer)
  await assertReconciliationIsPrivate(ctx, env, fixture, member)
  await assertMemberRemovalReleasesReferences(ctx, env, fixture, member)
}
