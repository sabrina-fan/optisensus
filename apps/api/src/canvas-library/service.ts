import { lockLibraryNode, Replay, sourceLength } from '../personal-assets/store-library-node.js'
import { randomUUID } from 'node:crypto'
import { CanvasError } from '../canvas/index.js'
import { parseExpectedVersion, parseProjectId } from '../canvas/scope.js'
import { assertKeys, plainRecord, identifierValue, failInput } from '../canvas/validate.js'
import { entryHolder, callerOf, newReceiptId } from '../personal-assets/common.js'
import { PersonalAssetError } from '../personal-assets/errors.js'
import { parseCreateEntryBody } from '../personal-assets/policy.js'
import type { PersonalAssetEntryWrite } from '../personal-assets/types.js'
import { acquirePersonalHold } from '../personal-assets/storage.js'
import {
  acquireReservedHold,
  compensateReservations,
  reservationFor,
  reserveCanvasHold,
} from '../canvas-hold-reservations.js'
import { digest } from './receipt.js'
import { mediaFile, type Request } from './source.js'

function conflict(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
}
function stale(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布版本已变化')
}
async function checkWriter(request: Request) {
  const { scope } = request
  const current = await request.reauthorize()
  if (
    !current.canWrite ||
    current.userId !== scope.userId ||
    current.workspaceId !== scope.workspaceId ||
    current.ownerNamespace !== scope.ownerNamespace ||
    current.workbench !== 'ic'
  )
    conflict()
}
async function commit(request: Request, entry: PersonalAssetEntryWrite, version: number) {
  const { scope, personal, platform } = request
  const caller = callerOf(scope)
  const storage = { ...request, caller }
  const hold = entry.file
    ? reservationFor('library:' + randomUUID(), entryHolder(entry.entryId), entry.file.assetVersionId)
    : undefined
  try {
    if (hold) {
      await reserveCanvasHold(storage, hold)
      await acquireReservedHold(
        storage,
        hold,
        () => acquirePersonalHold(platform, caller, hold.platformVersionId, hold.holderId),
        conflict,
      )
    }
    await checkWriter(request)
    await personal.createEntries({
      scope,
      entries: [entry],
      now: new Date(),
      receiptId: newReceiptId(),
      beforeCreate: (tx) => lockLibraryNode(tx, request, version, entry, hold),
    })
    return entry.entryId
  } catch (error) {
    if (hold) await compensateReservations(storage, [hold])
    if (error instanceof Replay) return error.id
    throw error
  }
}

function isMedia(kind: string): kind is 'image' | 'audio' | 'video' {
  return ['image', 'audio', 'video'].includes(kind)
}
async function snapshot(
  request: Request,
  version: number,
  entryId: string,
): Promise<PersonalAssetEntryWrite> {
  const { canvasId, nodeId } = request
  const canvas = await request.open()
  if (canvas.version !== version) stale()
  const node = canvas.document.nodes.find((n) => n.id === nodeId)
  if (!node) return failInput('请选择有效节点')
  const title = node.title.replace(/\s+/gu, ' ').trim().slice(0, 200) || '画布素材'
  const base = { title, source: 'canvas', metadata: { canvasId, nodeId, canvasVersion: version } }
  const kind = node.type
  if (kind === 'text') {
    const content = node.metadata.content ?? node.metadata.text
    if (typeof content !== 'string' || !content.trim()) return failInput('节点正文为空')
    parseCreateEntryBody({ ...base, kind, content })
    return { ...base, entryId, kind, content, tags: [], category: null, file: null }
  }
  if (!isMedia(kind)) return failInput('不支持该节点类型')
  const file = await mediaFile(request, canvas, node)
  return { ...base, entryId, kind, content: null, tags: [], category: null, file }
}

export async function saveNode(request: Request, raw: unknown) {
  const body = plainRecord(raw, '存素材', failInput)
  assertKeys(body, ['requestId', 'expectedVersion'], [], '存素材', failInput)
  const requestId = identifierValue(body.requestId, '请求编号', failInput)
  const canvasVersion = parseExpectedVersion(body.expectedVersion)
  const canvasId = parseProjectId(request.canvasId)
  const nodeId = identifierValue(request.nodeId, '节点编号', failInput)
  const { userId, workspaceId, ownerNamespace } = request.scope
  // 同键的候选各有独立持有者，竞争失败时仅回收自己的版本持有。
  const key = digest(userId, workspaceId, ownerNamespace, requestId)
  const source = digest(canvasId, nodeId, String(canvasVersion)).slice(0, sourceLength)
  const entry = await snapshot(
    request,
    canvasVersion,
    'cae_n' + key + source + randomUUID().replaceAll('-', ''),
  )
  const entryId = await commit(request, entry, canvasVersion)
  return {
    status: 201,
    body: {
      status: 'ok',
      requestId,
      canvasId,
      nodeId,
      canvasVersion,
      entryId,
      version: entry.file?.assetVersionId ?? null,
    },
  }
}
