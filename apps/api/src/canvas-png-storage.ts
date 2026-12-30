import { archivePrefix } from './canvas-library/receipt.ts'
import { randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.ts'
import type { AssetStore } from './asset-store.ts'
import type { ImportNewAssetInput } from './asset-store-import.ts'
import {
  reservationFor,
  reserveCanvasHold,
  acquireReservedHold,
  type CanvasReservation,
} from './canvas-hold-reservations.ts'
import type { CanvasHttpScope } from './canvas-http-scope.ts'
import type { CanvasStore } from './canvas-store.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.ts'
import { uploadMediaVersion, putUploadPart } from './imports-upload.ts'
import { isRecord, sha256Hex } from './imports/util.ts'
import { MP002_PATHS } from './mp-002-contract.ts'
import { CanvasError } from './canvas/index.ts'
import type { PngItem } from './canvas-png-input.ts'

export type PngContext = {
  scope: CanvasHttpScope
  canvasId: string
  assetStore: AssetStore
  store: CanvasStore
  reauthorize: () => Promise<AuthorizedWorkbenchScope>
  platform: PlatformAssetsClient
  caller: PlatformCaller
  baseUrl: string
}

export function conflict(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布或图片版本已变化')
}

export async function checkWriter(input: PngContext) {
  const { scope } = input
  const current = await input.reauthorize()
  if (
    !current.canWrite ||
    current.workbench !== 'ic' ||
    current.workspaceId !== scope.workspaceId ||
    current.ownerNamespace !== scope.ownerNamespace ||
    current.userId !== scope.userId
  )
    accessFail('ROLE_FORBIDDEN', '画布写入权限已变化', 403, 'canvas_png_revoked')
}

export function holder(batch: string, item: PngItem, assetId: string, version: string) {
  return 'canvas-png:' + sha256Hex(JSON.stringify([batch, item.nodeId, assetId, version]))
}

function unavailable(): never {
  return accessFail('CANVAS_MEDIA_UNAVAILABLE', '画布图片存储版本不可用', 409, 'png_unavailable')
}

function checkRetention(until: string, mode: 'new' | 'held') {
  const deadline = Date.parse(until)
  if (!Number.isFinite(deadline) || (mode === 'new' && deadline <= Date.now())) return unavailable()
}

export async function checkVersion(
  input: PngContext,
  item: PngItem,
  versionId: string,
  assetId: string,
  mode: 'new' | 'held' = 'new',
) {
  const actual = await input.platform.getVersion(input.caller, versionId)
  checkRetention(actual.retentionUntil, mode)
  if (
    actual.fileName !== assetId + '.png' ||
    actual.versionId !== versionId ||
    actual.status !== 'ready' ||
    actual.contentType !== 'image/png' ||
    actual.sha256 !== item.sha256 ||
    actual.byteSize !== item.bytes.length ||
    actual.retentionClass !== 'temp'
  )
    return unavailable()
}

// 只向配置的中台代理签发的上传路径发送字节，不接受用户传入的 URL。
function uploader(baseUrl: string) {
  const base = new URL(baseUrl)
  const prefix = base.pathname.replace(/\/+$/u, '') + MP002_PATHS.cosGrant('')
  return async (raw: string, bytes: Buffer, type: string) => {
    const url = new URL(raw)
    if (
      url.origin !== base.origin ||
      url.username ||
      url.password ||
      url.hash ||
      !url.pathname.startsWith(prefix) ||
      !/^[\w.:-]+$/u.test(url.pathname.slice(prefix.length))
    )
      return false
    return putUploadPart(raw, bytes, type)
  }
}

export async function uploadImage(
  input: PngContext,
  item: PngItem,
  batch: string,
): Promise<ImportNewAssetInput> {
  const { scope, canvasId, platform, caller } = input
  const assetId = 'ast_' + randomUUID()
  const fileName = assetId + '.png'
  const uploaded = await uploadMediaVersion(
    platform,
    caller,
    {
      name: fileName,
      mimeType: 'image/png',
      bytes: item.bytes.length,
      sha256: item.sha256,
      data: item.bytes,
    },
    uploader(input.baseUrl),
    { retentionClass: 'temp' },
  )
  const version = uploaded.platformVersionId
  await checkVersion(input, item, version, assetId)
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    assetId,
    projectId: canvasId,
    linkId: 'alv_' + randomUUID(),
    name: '画布图片',
    category: 'image',
    purpose: 'reference',
    platformVersionId: version,
    platformUploadId: uploaded.uploadId,
    sha256: item.sha256,
    byteSize: item.bytes.length,
    contentType: 'image/png',
    fileName,
    references: [
      {
        projectId: canvasId,
        referenceId: archivePrefix(scope.userId, scope.ownerNamespace) + randomUUID(),
        holderId: holder(batch, item, assetId, version),
      },
    ],
  }
}

async function acquire(input: PngContext, row: CanvasReservation) {
  const { platform, caller } = input
  const { platformVersionId, holderId } = row
  const { hold } = await platform.request('POST', MP002_PATHS.holds(platformVersionId), caller, { holderId })
  if (
    !isRecord(hold) ||
    hold.versionId !== platformVersionId ||
    hold.holderId !== holderId ||
    hold.state !== 'active'
  )
    return unavailable()
}

export async function reserveImages(
  input: PngContext,
  assets: ImportNewAssetInput[],
  rows: CanvasReservation[],
) {
  const owner = 'png:' + randomUUID()
  for (const asset of assets) {
    const row = reservationFor(owner, asset.references[0]!.holderId, asset.platformVersionId)
    await reserveCanvasHold(input, row)
    rows.push(row)
    await acquireReservedHold(input, row, () => acquire(input, row), conflict)
  }
}

export async function renewImages(input: PngContext, rows: CanvasReservation[]) {
  for (const row of rows) {
    const now = new Date()
    if (
      !(await input.assetStore.renewOutboxLease(
        row.outboxId,
        row.owner,
        now,
        new Date(now.getTime() + 120000),
        row.token,
      ))
    )
      return conflict()
  }
}
