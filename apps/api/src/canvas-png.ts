import { resolveApiConfig } from './platform-readiness.ts'
import { AssetStoreConflict } from './asset-store.ts'
import type { ImportNewAssetInput } from './asset-store-import.ts'
import type { CanvasProject } from './canvas/index.ts'
import { compensateReservations, type CanvasReservation } from './canvas-hold-reservations.ts'
import { appendImages, authorizeSource, type PngRequest } from './canvas-png-document.ts'
import { parseCanvasPng, type PngItem } from './canvas-png-input.ts'
import {
  checkVersion,
  checkWriter,
  conflict,
  holder,
  renewImages,
  reserveImages,
  uploadImage,
  type PngContext,
} from './canvas-png-storage.ts'
import { isRecord, sha256Hex } from './imports/util.ts'

function batchKey({ scope, canvasId }: PngContext, request: PngRequest) {
  const { workspaceId, userId, ownerNamespace } = scope
  const { expectedVersion, source, items } = request
  return sha256Hex(
    JSON.stringify([
      workspaceId,
      ownerNamespace,
      userId,
      canvasId,
      expectedVersion,
      source,
      items.map((i) => [i.nodeId, i.x, i.y, i.sha256]),
    ]),
  )
}

function nodeReference(current: CanvasProject, item: PngItem) {
  const node = current.document.nodes.find((n) => n.id === item.nodeId)
  const reference = node?.metadata.assetReference
  if (
    !isRecord(reference) ||
    typeof reference.assetId !== 'string' ||
    typeof reference.versionId !== 'string'
  )
    return conflict()
  return {
    assetId: reference.assetId,
    versionId: reference.versionId,
    referenceId: reference.referenceId,
    versionLinkId: reference.versionLinkId,
  }
}
async function replayItem(input: PngContext, current: CanvasProject, batch: string, item: PngItem) {
  const reference = nodeReference(current, item)
  const { assetId, versionId } = reference
  const {
    assetStore,
    canvasId,
    scope: { workspaceId, ownerNamespace },
  } = input
  const ref = await assetStore.referenceFor(canvasId, assetId, workspaceId, ownerNamespace)
  if (
    ref?.state !== 'active' ||
    ref.id !== reference.referenceId ||
    ref.versionLinkId !== reference.versionLinkId ||
    ref.platformVersionId !== versionId ||
    ref.holderId !== holder(batch, item, assetId, versionId)
  )
    return conflict()
  await verifyLink(input, item, assetId, versionId, ref.versionLinkId)
}
async function verifyLink(
  input: PngContext,
  item: PngItem,
  assetId: string,
  versionId: string,
  linkId: string,
) {
  const {
    assetStore,
    canvasId,
    scope: { workspaceId, ownerNamespace },
  } = input
  const asset = await assetStore.assetById(assetId, workspaceId, ownerNamespace)
  const link = await assetStore.versionLinkByPlatformId(versionId, workspaceId, ownerNamespace)
  if (
    asset?.status !== 'active' ||
    asset.projectId !== canvasId ||
    asset.currentVersionLinkId !== linkId ||
    link?.id !== linkId ||
    link.assetId !== assetId ||
    link.sha256 !== item.sha256 ||
    link.byteSize !== item.bytes.length
  )
    return conflict()
  await checkVersion(input, item, versionId, assetId, 'held')
}

async function prepare(
  input: PngContext,
  current: CanvasProject,
  request: PngRequest,
  batch: string,
  rows: CanvasReservation[],
) {
  if (current.version !== request.expectedVersion) return
  if (request.items.some((i) => current.document.nodes.some((n) => n.id === i.nodeId))) return conflict()
  await authorizeSource(input, current, request.source)
  const assets: ImportNewAssetInput[] = []
  for (const item of request.items) assets.push(await uploadImage(input, item, batch))
  const document = appendImages(current, request, assets)
  await reserveImages(input, assets, rows)
  return { document, assets }
}

// 登记应答丢失也可能已经提交。仅清理本次随机 ID 且未被其他项目采用的新行。
async function undoRegistration(input: PngContext, assets: ImportNewAssetInput[]) {
  const { workspaceId, ownerNamespace } = input.scope
  for (const asset of assets) {
    const refs = await input.assetStore.referencesForAsset(asset.assetId, workspaceId, ownerNamespace)
    const [ref] = refs
    const expected = asset.references[0]!
    if (
      refs.length !== 1 ||
      !ref ||
      ref.id !== expected.referenceId ||
      ref.projectId !== input.canvasId ||
      ref.versionLinkId !== asset.linkId ||
      ref.platformVersionId !== asset.platformVersionId ||
      ref.holderId !== expected.holderId
    )
      return
  }
  await input.assetStore.deleteImportedAssets({
    workspaceId,
    ownerNamespace,
    assetIds: assets.map((a) => a.assetId),
    linkIds: assets.map((a) => a.linkId),
    referenceIds: assets.map((a) => a.references[0]!.referenceId),
  })
}

async function commit(input: PngContext, request: PngRequest) {
  const { workspaceId, ownerNamespace, workbench } = input.scope
  const target = {
    scope: { workspaceId, ownerNamespace, workbench },
    projectId: input.canvasId,
    expectedVersion: request.expectedVersion,
    document: undefined,
  }
  const batch = batchKey(input, request)
  const rows: CanvasReservation[] = []
  try {
    const before = await input.store.open(target)
    const prepared = await prepare(input, before, request, batch, rows)
    return await input.store.saveDocumentLocked(target, {
      state: { registrationAttempted: false },
      async run(locked, state) {
        const { current } = locked
        if (current.version === request.expectedVersion + 1) {
          for (const item of request.items) await replayItem(input, current, batch, item)
          await authorizeSource(input, current, request.source)
          await checkWriter(input)
          return current
        }
        if (!prepared || current.version !== request.expectedVersion) return conflict()
        const { document, assets } = prepared
        for (const [i, asset] of assets.entries())
          await checkVersion(input, request.items[i]!, asset.platformVersionId, asset.assetId)
        await authorizeSource(input, current, request.source)
        await renewImages(input, rows)
        await checkWriter(input)
        const saved = await locked.persist(document)
        state.registrationAttempted = true
        await input.assetStore.registerImportedAssets({ assets, reusedReferences: [] })
        return saved
      },
      async abort(state) {
        if (!state.registrationAttempted || !prepared) return
        // 仅在重新锁定且证实原版本未提交时补偿本次新建的行。
        const { assets } = prepared
        await input.store.saveDocumentLocked(target, {
          state: null,
          async run({ current }) {
            if (current.version === request.expectedVersion) await undoRegistration(input, assets)
            return current
          },
        })
      },
    })
  } catch (error) {
    if (error instanceof AssetStoreConflict) return conflict()
    throw error
  } finally {
    await compensateReservations(input, rows)
  }
}

export type PngUpload = { query: Record<string, unknown>; mime: string | undefined; body: unknown }

export async function saveCanvasPng(
  context: Omit<PngContext, 'caller' | 'baseUrl'>,
  { query, mime, body }: PngUpload,
) {
  const request = await parseCanvasPng(query, mime, body)
  const { userId, ownerNamespace } = context.scope
  const canvas = await commit(
    {
      ...context,
      caller: { actorId: userId, ownerNamespace },
      baseUrl: resolveApiConfig(process.env).platform.baseUrl,
    },
    request,
  )
  return { status: 200, body: { status: 'ok', canvas } }
}
