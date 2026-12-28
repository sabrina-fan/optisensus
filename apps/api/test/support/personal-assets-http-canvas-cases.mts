import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { databaseAdminUrl } from '@optisensus/database'
import type { AssetStore } from '../../src/asset-store.ts'
import type { CanvasDocument, CanvasNode } from '../../src/canvas/index.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type ActiveAccount,
} from './permissions-http-flow.mts'
import {
  canvasPath,
  copyCanvas,
  createCanvas,
  deleteCanvas,
  openCanvas,
  type CanvasProjectView,
} from './canvas-http-client.mts'
import {
  listPersonal,
  requestPersonal,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { installIc011ReceiptFailureTrigger } from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'

type Group = {
  account: ActiveAccount
  workspaceId: string
  namespace: string
  workbench: 'ic'
}

type ImportDeclaration = { nodeId: string; entryId: string; requestId: string }
type AssetBinding = { assetId: string; versionLinkId: string; referenceId: string; versionId: string }

function groupOf(workspace: IcWorkspace, account = workspace.account): Group {
  return {
    account,
    workspaceId: workspace.workspaceId,
    namespace: workspace.namespace,
    workbench: 'ic',
  }
}

function canvasDocumentPath(workspaceId: string, canvasId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/canvases/${canvasId}/document`
}

function canvasNode(type: 'text' | 'image' | 'video' | 'audio', title: string, x: number): CanvasNode {
  const size =
    type === 'video'
      ? { width: 416, height: 300 }
      : type === 'audio'
        ? { width: 416, height: 144 }
        : type === 'image'
          ? { width: 288, height: 232 }
          : { width: 288, height: 168 }
  return {
    id: randomUUID(),
    type,
    title,
    position: { x, y: 80 },
    ...size,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: {},
  }
}

function bindingOf(node: CanvasNode): AssetBinding {
  const value = node.metadata.assetReference
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  const binding = value as Partial<AssetBinding>
  assert.ok(binding.assetId && binding.versionLinkId && binding.referenceId && binding.versionId)
  return binding as AssetBinding
}

function hasCanvasPersonalHold(
  platform: AssetsPlatformStub,
  versionId: string,
  canvasId: string,
  nodeId: string,
): boolean {
  const prefix = `canvas-personal:${canvasId}:${nodeId}:`
  return platform
    .activeHolds(versionId)
    .some((holderId) => holderId.startsWith(prefix) && /^[0-9a-f]{8}$/.test(holderId.slice(prefix.length)))
}

function codeOf(response: ApiResponse): string {
  const code = (response.body as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}

async function createEntry(
  ctx: FlowContext,
  workspace: IcWorkspace,
  body: Record<string, unknown>,
): Promise<PersonalAssetEntryView> {
  const response = await requestPersonal(ctx, workspace.account.cookie, workspace.workspaceId, '/entries', {
    body,
  })
  assert.equal(response.status, 201, response.text)
  const entry = (response.body as { entry?: PersonalAssetEntryView }).entry
  assert.ok(entry)
  return entry
}

async function saveDocument(
  ctx: FlowContext,
  group: Group,
  canvasId: string,
  expectedVersion: number,
  document: CanvasDocument,
  imports?: readonly ImportDeclaration[],
): Promise<ApiResponse> {
  return ctx.client.request(canvasDocumentPath(group.workspaceId, canvasId), {
    method: 'PUT',
    cookie: group.account.cookie,
    body: {
      expectedVersion,
      document,
      ...(imports?.length ? { imports } : {}),
    },
  })
}

function savedCanvas(response: ApiResponse, status = 200): CanvasProjectView {
  assert.equal(response.status, status, response.text)
  const canvas = (response.body as { canvas?: CanvasProjectView }).canvas
  assert.ok(canvas)
  return canvas
}

async function previewMedia(
  ctx: FlowContext,
  group: Group,
  canvas: CanvasProjectView,
  nodeId: string,
): Promise<ApiResponse> {
  return ctx.client.request(
    canvasPath(group, canvas.id) +
      `/media/preview?version=${canvas.version}&nodeId=${encodeURIComponent(nodeId)}`,
    { cookie: group.account.cookie },
  )
}

async function withAssetStore<T>(
  env: ApiHttpTestEnvironment,
  run: (store: AssetStore) => Promise<T>,
): Promise<T> {
  const { connectAssetStore } = (await import(
    new URL('../../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../../src/asset-store.ts')
  const store = await connectAssetStore(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  try {
    return await run(store)
  } finally {
    await store.disconnect()
  }
}

async function listedEntry(
  ctx: FlowContext,
  group: Group,
  entryId: string,
): Promise<PersonalAssetEntryView | undefined> {
  return (await listPersonal(ctx, group.account.cookie, group.workspaceId)).entries.find(
    (entry) => entry.id === entryId,
  )
}

async function projectReference(
  env: ApiHttpTestEnvironment,
  group: Group,
  canvasId: string,
  binding: AssetBinding,
) {
  return withAssetStore(env, (store) =>
    store.referenceFor(canvasId, binding.assetId, group.workspaceId, group.namespace),
  )
}

function mediaCopies(document: CanvasDocument, canvasId: string, nodeId: string): CanvasNode {
  const source = document.nodes.find((node) => node.id === nodeId)!
  const metadata = { ...source.metadata }
  delete metadata.importRequestId
  return {
    ...source,
    id: randomUUID(),
    title: source.title + ' · 共享副本',
    position: { x: source.position.x + 360, y: source.position.y },
    metadata,
  }
}

export async function runCanvasValidationAndDeleteScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const canvas = await createCanvas(ctx, group, { name: '个人素材校验与删除' })
  const text = await createEntry(ctx, workspace, {
    kind: 'text',
    title: '可删除关联的文字素材',
    content: '独立画布文本节点内容',
  })
  const png = syntheticPng(41, 220)
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '可删除关联的图片素材',
    fileName: 'owned-image.png',
    contentType: 'image/png',
    contentBase64: png.toString('base64'),
  })
  const textNode = canvasNode('text', text.title, 80)
  const imageNode = canvasNode('image', image.title, 420)
  const imports = [
    { nodeId: textNode.id, entryId: text.id, requestId: randomUUID() },
    { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
  ]
  const saved = savedCanvas(
    await saveDocument(
      ctx,
      group,
      canvas.id,
      canvas.version,
      { ...canvas.document, nodes: [textNode, imageNode] },
      imports,
    ),
  )
  assert.equal(saved.version, 2)
  const storedImage = saved.document.nodes.find((node) => node.id === imageNode.id)!
  const projectBinding = bindingOf(storedImage)
  const ownerImage = (await listedEntry(ctx, group, image.id))!
  const personalReference = ownerImage.references[0]!
  assert.equal(personalReference.assetVersionId, image.assetVersionId)
  assert.equal(personalReference.target, `canvas:${canvas.id}:node:${imageNode.id}`)
  assert.equal(platform.isHeld(image.assetVersionId!, `personal-entry:${image.id}`), true)
  assert.equal(platform.isHeld(image.assetVersionId!, `personal-ref:${personalReference.id}`), true)
  assert.equal(hasCanvasPersonalHold(platform, projectBinding.versionId, canvas.id, storedImage.id), true)

  const badMetadataNode = canvasNode('image', '伪造元数据', 900)
  badMetadataNode.metadata = { forged: true }
  const fakePublicNode = canvasNode('image', '伪造导入记录', 900)
  fakePublicNode.metadata = { importRequestId: randomUUID() }
  const forgedStorageNode = canvasNode('image', '伪造个人存储键', 900)
  forgedStorageNode.metadata = { storageKey: `canvas-personal:${randomUUID()}` }
  const mismatchedNode = canvasNode('image', '类型不匹配', 900)
  const malformedRequestNode = canvasNode('text', '非法请求标识', 900)
  const duplicateRequestId = randomUUID()
  const duplicateOne = canvasNode('text', '重复请求一', 900)
  const duplicateTwo = canvasNode('text', '重复请求二', 1240)
  const invalidAttempts: Array<{
    document: CanvasDocument
    imports?: ImportDeclaration[]
    status: number
    code: string
  }> = [
    {
      document: { ...saved.document, nodes: [...saved.document.nodes, badMetadataNode] },
      imports: [{ nodeId: badMetadataNode.id, entryId: image.id, requestId: randomUUID() }],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
    {
      document: { ...saved.document, nodes: [...saved.document.nodes, mismatchedNode] },
      imports: [{ nodeId: mismatchedNode.id, entryId: text.id, requestId: randomUUID() }],
      status: 400,
      code: 'PERSONAL_ASSET_INVALID_INPUT',
    },
    {
      document: { ...saved.document, nodes: [...saved.document.nodes, fakePublicNode] },
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
    {
      document: { ...saved.document, nodes: [...saved.document.nodes, forgedStorageNode] },
      status: 400,
      code: 'INVALID_CANVAS_DOCUMENT',
    },
    {
      document: saved.document,
      imports: [{ nodeId: storedImage.id, entryId: image.id, requestId: randomUUID() }],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
    {
      document: { ...saved.document, nodes: [...saved.document.nodes, malformedRequestNode] },
      imports: [{ nodeId: malformedRequestNode.id, entryId: text.id, requestId: 'not-a-uuid' }],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
    {
      document: { ...saved.document, nodes: [...saved.document.nodes, duplicateOne, duplicateTwo] },
      imports: [
        { nodeId: duplicateOne.id, entryId: text.id, requestId: duplicateRequestId },
        { nodeId: duplicateTwo.id, entryId: text.id, requestId: duplicateRequestId },
      ],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
  ]
  for (const attempt of invalidAttempts) {
    const rejected = await saveDocument(
      ctx,
      group,
      canvas.id,
      saved.version,
      attempt.document,
      attempt.imports,
    )
    assert.equal(rejected.status, attempt.status, rejected.text)
    assert.equal(codeOf(rejected), attempt.code)
  }
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
  assert.equal(
    await withAssetStore(
      env,
      async (store) => (await store.assetsForProject(canvas.id, group.workspaceId, group.namespace)).length,
    ),
    1,
  )

  const removedEntry = await requestPersonal(
    ctx,
    group.account.cookie,
    group.workspaceId,
    `/entries/${image.id}/delete`,
    { body: {} },
  )
  assert.equal(removedEntry.status, 200, removedEntry.text)
  assert.deepEqual((removedEntry.body as { outbox: { pending: number } }).outbox.pending, 0)
  assert.equal(await listedEntry(ctx, group, image.id), undefined)
  assert.equal(platform.isHeld(image.assetVersionId!, `personal-entry:${image.id}`), false)
  assert.equal(platform.isHeld(image.assetVersionId!, `personal-ref:${personalReference.id}`), false)
  assert.equal(hasCanvasPersonalHold(platform, projectBinding.versionId, canvas.id, storedImage.id), true)
  assert.equal((await projectReference(env, group, canvas.id, projectBinding))?.state, 'active')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
  const projectPreview = await previewMedia(ctx, group, saved, storedImage.id)
  assert.equal(projectPreview.status, 200, projectPreview.text)
  assert.deepEqual(projectPreview.bytes, png)

  const removedCanvas = await deleteCanvas(ctx, group, {
    canvasId: canvas.id,
    expectedVersion: saved.version,
  })
  assert.equal(removedCanvas.status, 'deleted')
  assert.equal((await projectReference(env, group, canvas.id, projectBinding))?.state, 'released')
  assert.equal(hasCanvasPersonalHold(platform, projectBinding.versionId, canvas.id, storedImage.id), false)
  const remainingText = await listedEntry(ctx, group, text.id)
  assert.ok(remainingText)
  assert.deepEqual(remainingText.references, [])
}

export async function runCanvasReplacementScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const canvas = await createCanvas(ctx, group, { name: '共享引用替换保护' })
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '共享图片副本',
    fileName: 'shared-copy.png',
    contentType: 'image/png',
    contentBase64: syntheticPng(52, 210).toString('base64'),
  })
  const audio = await createEntry(ctx, workspace, {
    kind: 'audio',
    title: '替换音频副本',
    fileName: 'shared-copy.mp3',
    contentType: 'audio/mpeg',
    contentBase64: Buffer.from('synthetic-audio-shared-copy').toString('base64'),
  })
  const imageNode = canvasNode('image', image.title, 80)
  const audioNode = canvasNode('audio', audio.title, 460)
  const saved = savedCanvas(
    await saveDocument(
      ctx,
      group,
      canvas.id,
      canvas.version,
      { ...canvas.document, nodes: [imageNode, audioNode] },
      [
        { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
        { nodeId: audioNode.id, entryId: audio.id, requestId: randomUUID() },
      ],
    ),
  )
  const storedImage = saved.document.nodes.find((node) => node.id === imageNode.id)!
  const storedAudio = saved.document.nodes.find((node) => node.id === audioNode.id)!
  const imageBinding = bindingOf(storedImage)
  const audioBinding = bindingOf(storedAudio)
  const imageCopy = mediaCopies(saved.document, canvas.id, imageNode.id)
  const audioReplacement = mediaCopies(saved.document, canvas.id, audioNode.id)
  const replaced = savedCanvas(
    await saveDocument(ctx, group, canvas.id, saved.version, {
      ...saved.document,
      nodes: [storedImage, imageCopy, audioReplacement],
    }),
  )
  assert.equal(replaced.version, 3)
  assert.equal((await projectReference(env, group, canvas.id, imageBinding))?.state, 'active')
  assert.equal((await projectReference(env, group, canvas.id, audioBinding))?.state, 'active')
  assert.equal(hasCanvasPersonalHold(platform, imageBinding.versionId, canvas.id, storedImage.id), true)
  assert.equal(hasCanvasPersonalHold(platform, audioBinding.versionId, canvas.id, storedAudio.id), true)
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 1)
  assert.deepEqual((await listedEntry(ctx, group, audio.id))?.references, [])

  const withoutOriginalImage = savedCanvas(
    await saveDocument(ctx, group, canvas.id, replaced.version, {
      ...replaced.document,
      nodes: [imageCopy, audioReplacement],
    }),
  )
  assert.equal(withoutOriginalImage.version, 4)
  assert.equal((await projectReference(env, group, canvas.id, imageBinding))?.state, 'active')
  assert.equal(hasCanvasPersonalHold(platform, imageBinding.versionId, canvas.id, storedImage.id), true)
  assert.deepEqual((await listedEntry(ctx, group, image.id))?.references, [])

  const cleared = savedCanvas(
    await saveDocument(ctx, group, canvas.id, withoutOriginalImage.version, {
      ...withoutOriginalImage.document,
      nodes: [],
    }),
  )
  assert.equal(cleared.version, 5)
  for (const [binding, nodeId] of [
    [imageBinding, imageCopy.id],
    [audioBinding, audioReplacement.id],
  ] as const) {
    assert.equal((await projectReference(env, group, canvas.id, binding))?.state, 'released')
    assert.equal(hasCanvasPersonalHold(platform, binding.versionId, canvas.id, nodeId), false)
  }
}

export async function runCanvasCollaborationScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const ownerGroup = groupOf(workspace)
  const platform = env.platform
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
    await saveDocument(
      ctx,
      ownerGroup,
      canvas.id,
      canvas.version,
      { ...canvas.document, nodes: [textNode, imageNode] },
      [
        { nodeId: textNode.id, entryId: text.id, requestId: randomUUID() },
        { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
      ],
    ),
  )
  const storedImage = saved.document.nodes.find((node) => node.id === imageNode.id)!
  const imageBinding = bindingOf(storedImage)
  const ownerImage = (await listedEntry(ctx, ownerGroup, image.id))!
  const ownerImageRef = ownerImage.references[0]!
  const member = await createActiveAccount(ctx, 'ic011-canvas-member@example.test', 'IC011 画布协作者')
  const viewer = await createActiveAccount(ctx, 'ic011-canvas-viewer@example.test', 'IC011 画布只读成员')
  const memberInvite = await inviteMember(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    member.email,
    'member',
  )
  await acceptInvitation(ctx, member.cookie, memberInvite)
  const viewerInvite = await inviteMember(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, viewerInvite)
  const memberGroup = groupOf(workspace, member)
  const viewerGroup = groupOf(workspace, viewer)

  assert.deepEqual(await openCanvas(ctx, memberGroup, canvas.id), saved)
  assert.deepEqual(await openCanvas(ctx, viewerGroup, canvas.id), saved)
  assert.deepEqual((await listPersonal(ctx, member.cookie, workspace.workspaceId)).entries, [])
  assert.deepEqual((await listPersonal(ctx, viewer.cookie, workspace.workspaceId)).entries, [])
  const memberPreview = await previewMedia(ctx, memberGroup, saved, storedImage.id)
  assert.equal(memberPreview.status, 200, memberPreview.text)
  assert.deepEqual(memberPreview.bytes, png)
  const viewerPreview = await previewMedia(ctx, viewerGroup, saved, storedImage.id)
  assert.equal(viewerPreview.status, 200, viewerPreview.text)
  assert.deepEqual(viewerPreview.bytes, png)

  const crossUserNode = canvasNode('image', '越权导入', 900)
  const crossUserImport = await saveDocument(
    ctx,
    memberGroup,
    canvas.id,
    saved.version,
    { ...saved.document, nodes: [...saved.document.nodes, crossUserNode] },
    [{ nodeId: crossUserNode.id, entryId: image.id, requestId: randomUUID() }],
  )
  assert.equal(crossUserImport.status, 404, crossUserImport.text)
  assert.equal(codeOf(crossUserImport), 'PERSONAL_ASSET_NOT_FOUND')
  assert.deepEqual(await openCanvas(ctx, ownerGroup, canvas.id), saved)

  const viewerWrite = await saveDocument(ctx, viewerGroup, canvas.id, saved.version, saved.document)
  assert.equal(viewerWrite.status, 403, viewerWrite.text)
  assert.equal(codeOf(viewerWrite), 'ROLE_FORBIDDEN')
  assert.deepEqual(await openCanvas(ctx, ownerGroup, canvas.id), saved)

  const memberRemovedImage = savedCanvas(
    await saveDocument(ctx, memberGroup, canvas.id, saved.version, {
      ...saved.document,
      nodes: saved.document.nodes.filter((node) => node.id !== storedImage.id),
    }),
  )
  assert.equal(memberRemovedImage.version, 3)
  assert.equal(platform.isHeld(image.assetVersionId!, `personal-ref:${ownerImageRef.id}`), false)
  assert.equal(hasCanvasPersonalHold(platform, imageBinding.versionId, canvas.id, storedImage.id), false)
  assert.equal((await projectReference(env, ownerGroup, canvas.id, imageBinding))?.state, 'released')
  assert.deepEqual((await listedEntry(ctx, ownerGroup, image.id))?.references, [])
  assert.equal((await listedEntry(ctx, ownerGroup, text.id))?.references.length, 1)

  const textEntry = (await listedEntry(ctx, ownerGroup, text.id))!
  const textReferenceId = textEntry.references[0]!.id
  await deleteCanvas(ctx, ownerGroup, {
    canvasId: canvas.id,
    expectedVersion: memberRemovedImage.version,
  })
  assert.deepEqual((await listedEntry(ctx, ownerGroup, text.id))?.references, [])
  assert.equal(platform.isHeld(text.assetVersionId!, `personal-ref:${textReferenceId}`), false)
}

export async function runCanvasIdempotencyScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const canvas = await createCanvas(ctx, group, { name: '并发插入幂等' })
  const text = await createEntry(ctx, workspace, {
    kind: 'text',
    title: '幂等文字',
    content: '并发保存只写一次',
  })
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '幂等图片',
    fileName: 'idempotent.png',
    contentType: 'image/png',
    contentBase64: syntheticPng(74, 240).toString('base64'),
  })
  const textNode = canvasNode('text', text.title, 80)
  const imageNode = canvasNode('image', image.title, 430)
  const document = { ...canvas.document, nodes: [textNode, imageNode] }
  const imports = [
    { nodeId: textNode.id, entryId: text.id, requestId: randomUUID() },
    { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
  ]
  const [first, second] = await Promise.all([
    saveDocument(ctx, group, canvas.id, canvas.version, document, imports),
    saveDocument(ctx, group, canvas.id, canvas.version, document, imports),
  ])
  const firstSaved = savedCanvas(first)
  const secondSaved = savedCanvas(second)
  assert.equal(firstSaved.version, 2)
  assert.equal(secondSaved.version, 2)
  assert.deepEqual(firstSaved.document, secondSaved.document)
  assert.equal(firstSaved.document.media.length, 1)
  assert.equal(
    await withAssetStore(
      env,
      async (store) => (await store.assetsForProject(canvas.id, group.workspaceId, group.namespace)).length,
    ),
    1,
  )
  assert.equal((await listedEntry(ctx, group, text.id))?.references.length, 1)
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 1)
  const storedImage = firstSaved.document.nodes.find((node) => node.id === imageNode.id)!
  const binding = bindingOf(storedImage)
  assert.equal(hasCanvasPersonalHold(platform, binding.versionId, canvas.id, storedImage.id), true)
  assert.equal(platform.activeHolds(binding.versionId).length, 1)

  const requestCount = platform.requests.length
  const replay = savedCanvas(await saveDocument(ctx, group, canvas.id, canvas.version, document, imports))
  assert.deepEqual(replay, firstSaved)
  assert.equal(platform.requests.length, requestCount)
  assert.equal(
    await withAssetStore(
      env,
      async (store) => (await store.assetsForProject(canvas.id, group.workspaceId, group.namespace)).length,
    ),
    1,
  )

  const changedTitle = {
    ...document,
    nodes: document.nodes.map((node) =>
      node.id === imageNode.id ? { ...node, title: '并发后篡改标题' } : node,
    ),
  }
  const conflict = await saveDocument(ctx, group, canvas.id, canvas.version, changedTitle, imports)
  assert.equal(conflict.status, 412, conflict.text)
  assert.equal(codeOf(conflict), 'CANVAS_VERSION_CONFLICT')
  const changedRequest = imports.map((item, index) =>
    index === 1 ? { ...item, requestId: randomUUID() } : item,
  )
  const requestConflict = await saveDocument(ctx, group, canvas.id, canvas.version, document, changedRequest)
  assert.equal(requestConflict.status, 412, requestConflict.text)
  assert.equal(codeOf(requestConflict), 'CANVAS_VERSION_CONFLICT')

  const beforeCopy = await openCanvas(ctx, group, canvas.id)
  assert.equal(beforeCopy.updatedAt, firstSaved.updatedAt)
  const copied = await copyCanvas(ctx, group, {
    canvasId: canvas.id,
    expectedVersion: beforeCopy.version,
    name: '并发插入幂等副本',
  })
  assert.notEqual(copied.id, canvas.id)
  const afterCopy = await openCanvas(ctx, group, canvas.id)
  assert.equal(afterCopy.updatedAt, beforeCopy.updatedAt)
  assert.equal(afterCopy.version, beforeCopy.version)

  const movedDocument = (x: number) => ({
    ...afterCopy.document,
    nodes: afterCopy.document.nodes.map((node, index) =>
      index === 0 ? { ...node, position: { ...node.position, x } } : node,
    ),
  })
  const [writeA, writeB] = await Promise.all([
    saveDocument(ctx, group, canvas.id, afterCopy.version, movedDocument(120)),
    saveDocument(ctx, group, canvas.id, afterCopy.version, movedDocument(240)),
  ])
  const winnerResponse = writeA.status === 200 ? writeA : writeB
  const loserResponse = writeA.status === 200 ? writeB : writeA
  const winner = savedCanvas(winnerResponse)
  assert.equal(loserResponse.status, 412, loserResponse.text)
  assert.equal(codeOf(loserResponse), 'CANVAS_VERSION_CONFLICT')
  const afterConcurrent = await openCanvas(ctx, group, canvas.id)
  assert.equal(afterConcurrent.version, winner.version)
  assert.equal(afterConcurrent.updatedAt, winner.updatedAt)
  assert.deepEqual(afterConcurrent.document, winner.document)

  const guardCanvas = await createCanvas(ctx, group, { name: '导入防护' })
  const guardNode = canvasNode('image', '被拒绝的导入', 80)
  const guardRequest = randomUUID()
  const guardDocument = { ...guardCanvas.document, nodes: [guardNode] }
  const guardImports = [{ nodeId: guardNode.id, entryId: image.id, requestId: guardRequest }]
  const forged = canvasNode('image', '伪造节点', 430)
  forged.metadata = { importRequestId: randomUUID() }
  const forgedResponse = await saveDocument(
    ctx,
    group,
    guardCanvas.id,
    guardCanvas.version,
    { ...guardCanvas.document, nodes: [guardNode, forged] },
    guardImports,
  )
  assert.equal(forgedResponse.status, 400, forgedResponse.text)
  assert.equal(codeOf(forgedResponse), 'INVALID_CANVAS_INPUT')
  assert.deepEqual(await openCanvas(ctx, group, guardCanvas.id), guardCanvas)
  assert.equal(
    await withAssetStore(
      env,
      async (store) =>
        (await store.assetsForProject(guardCanvas.id, group.workspaceId, group.namespace)).length,
    ),
    0,
  )

  const valid = savedCanvas(
    await saveDocument(ctx, group, guardCanvas.id, guardCanvas.version, guardDocument, guardImports),
  )
  assert.equal(valid.version, 2)
}

export async function runCanvasRollbackScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const canvas = await createCanvas(ctx, group, { name: '插入失败补偿' })
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '回滚图片',
    fileName: 'rollback.png',
    contentType: 'image/png',
    contentBase64: syntheticPng(85, 250).toString('base64'),
  })
  let lastNode: CanvasNode | undefined
  let lastImports: ImportDeclaration[] | undefined
  for (const fault of ['read', 'upload', 'complete', 'hold'] as const) {
    platform.failNext(fault)
    const node = canvasNode('image', '回滚节点 ' + fault, 80)
    const imports = [{ nodeId: node.id, entryId: image.id, requestId: randomUUID() }]
    const response = await saveDocument(
      ctx,
      group,
      canvas.id,
      canvas.version,
      { ...canvas.document, nodes: [node] },
      imports,
    )
    assert.notEqual(response.status, 200, `${fault}: ${response.text}`)
    assert.equal(codeOf(response), 'PERSONAL_ASSET_STORAGE_FAILED', `${fault}: ${response.text}`)
    assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
    assert.deepEqual((await listedEntry(ctx, group, image.id))?.references, [])
    assert.equal(hasCanvasPersonalHold(platform, image.assetVersionId!, canvas.id, node.id), false)
    assert.deepEqual(platform.activeHolds(image.assetVersionId!), [`personal-entry:${image.id}`])
    assert.equal(
      await withAssetStore(env, async (store) => {
        const assets = await store.assetsForProject(canvas.id, group.workspaceId, group.namespace)
        const pending = await store.pendingOutbox(group.workspaceId, group.namespace)
        assert.equal(pending.length, 0)
        return assets.length
      }),
      0,
    )
    lastNode = node
    lastImports = imports
  }

  assert.ok(lastNode && lastImports)
  const adminUrl = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const holdEventStart = platform.holdEvents.length
  const dropReceiptTrigger = await installIc011ReceiptFailureTrigger(adminUrl, workspace.account.userId)
  let receiptFailed: ApiResponse
  try {
    receiptFailed = await saveDocument(
      ctx,
      group,
      canvas.id,
      canvas.version,
      { ...canvas.document, nodes: [lastNode] },
      lastImports,
    )
  } finally {
    await dropReceiptTrigger()
  }
  assert.ok(receiptFailed.status >= 500, receiptFailed.text)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
  assert.deepEqual((await listedEntry(ctx, group, image.id))?.references, [])
  assert.deepEqual(platform.activeHolds(image.assetVersionId!), [`personal-entry:${image.id}`])
  const acquiredDuringFailure = platform.holdEvents
    .slice(holdEventStart)
    .filter(
      (event) =>
        event.action === 'acquire' &&
        event.ownerNamespace === workspace.namespace &&
        event.outcome === 'active',
    )
  assert.ok(acquiredDuringFailure.length >= 2)
  for (const event of acquiredDuringFailure) {
    assert.equal(platform.isHeld(event.versionId, event.holderId), false)
  }
  assert.equal(
    await withAssetStore(env, async (store) => {
      const assets = await store.assetsForProject(canvas.id, group.workspaceId, group.namespace)
      const pending = await store.pendingOutbox(group.workspaceId, group.namespace)
      assert.equal(pending.length, 0)
      return assets.length
    }),
    0,
  )

  const retried = savedCanvas(
    await saveDocument(
      ctx,
      group,
      canvas.id,
      canvas.version,
      { ...canvas.document, nodes: [lastNode] },
      lastImports,
    ),
  )
  assert.equal(retried.version, 2)
  assert.equal(retried.document.nodes.length, 1)
  assert.equal(retried.document.media.length, 1)
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 1)
  assert.equal(
    await withAssetStore(
      env,
      async (store) => (await store.assetsForProject(canvas.id, group.workspaceId, group.namespace)).length,
    ),
    1,
  )
  const replayed = savedCanvas(
    await saveDocument(
      ctx,
      group,
      canvas.id,
      canvas.version,
      { ...canvas.document, nodes: [lastNode] },
      lastImports,
    ),
  )
  assert.deepEqual(replayed, retried)
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 1)
}
