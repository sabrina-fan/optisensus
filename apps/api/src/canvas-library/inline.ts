import { randomUUID } from 'node:crypto'
import type { BusinessTransaction } from '@optisensus/database'
import { accessFail } from '../access-policy.js'
import {
  parseCanvasDocument,
  type CanvasDocument,
  type CanvasNode,
  type CanvasProject,
} from '../canvas/index.js'
import type { ImportResources } from '../canvas-personal-import-resources.js'
import type { AuthorizedWorkbenchScope } from '../workbench-access.service.js'
import {
  reservationFor,
  reserveCanvasHold,
  acquireReservedHold,
  type CanvasReservation,
} from '../canvas-hold-reservations.js'
import { acquirePersonalHold, uploadPersonalBytes } from '../personal-assets/storage.js'
import { safeFormat } from '../canvas-preview-source.js'
import { failInput } from '../canvas/validate.js'
import { archivePrefix } from './receipt.js'

type Save = ImportResources & {
  expectedVersion: number
  reauthorize?: () => Promise<AuthorizedWorkbenchScope>
}
function inlineData(node: CanvasNode) {
  const { dataUrl, mimeType } = node.metadata
  if (
    typeof dataUrl !== 'string' ||
    typeof mimeType !== 'string' ||
    !['image', 'video', 'audio'].includes(node.type)
  )
    return
  if (Object.keys(node.metadata).some((key) => !['dataUrl', 'mimeType', 'groupId'].includes(key))) return
  const prefix = 'data:' + mimeType + ';base64,'
  if (!safeFormat(mimeType) || !mimeType.startsWith(node.type + '/') || !dataUrl.startsWith(prefix)) return
  return decode(dataUrl.slice(prefix.length), mimeType)
}
function decode(encoded: string, mimeType: string) {
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length < 12 || bytes.length > 512 * 1024 || bytes.toString('base64') !== encoded)
    return failInput('内嵌素材数据无效')
  return { contentType: mimeType, bytes }
}

function revoked(): never {
  return accessFail('ROLE_FORBIDDEN', '画布写入权限已变化', 403, 'canvas_inline_revoked')
}

async function persist(
  input: Save,
  node: CanvasNode,
  data: NonNullable<ReturnType<typeof inlineData>>,
  temporary: CanvasReservation[],
) {
  const { scope, platform, caller } = input
  const { ownerNamespace, userId } = scope
  const assetId = 'ast_' + randomUUID()
  const fileName = assetId + '.' + data.contentType.split('/')[1]
  const upload = await uploadPersonalBytes(platform, caller, { ...data, fileName })
  const referenceId = archivePrefix(userId, ownerNamespace) + randomUUID()
  const versionId = upload.assetVersionId
  const row = reservationFor('inline:' + randomUUID(), 'ref:' + referenceId, versionId)
  temporary.push(row)
  await reserveCanvasHold(input, row)
  await acquireReservedHold(
    input,
    row,
    () => acquirePersonalHold(platform, caller, versionId, row.holderId),
    revoked,
  )
  const assetReference = { assetId, referenceId, versionId, versionLinkId: 'alv_' + randomUUID() }
  const media = {
    storageKey: 'inline:' + assetId,
    sha256: upload.sha256,
    bytes: upload.byteSize,
    mimeType: upload.contentType,
  }
  const metadata = {
    ...media,
    assetReference,
    ...(node.metadata.groupId === undefined ? {} : { groupId: node.metadata.groupId }),
  }
  return {
    node: { ...node, metadata },
    media: { ...media, path: 'files/' + fileName },
    row,
    uploadId: upload.platformUploadId,
    fileName,
  }
}

type Inline = Awaited<ReturnType<typeof persist>>
export async function prepareInline(
  input: Save,
  current: CanvasProject,
  document: CanvasDocument,
  temporary: CanvasReservation[],
) {
  const known = new Set(current.document.nodes.map((n) => n.id))
  const items: Inline[] = []
  for (const node of document.nodes) {
    if (known.has(node.id)) continue
    const data = inlineData(node)
    if (!data) continue
    if (!input.reauthorize) revoked()
    items.push(await persist(input, node, data, temporary))
  }
  if (!items.length) return
  const nodes = new Map(items.map((item) => [item.node.id, item.node]))
  const updated = parseCanvasDocument({
    ...document,
    nodes: document.nodes.map((n) => nodes.get(n.id) ?? n),
    media: [...document.media, ...items.map((i) => i.media)],
  })
  return { document: updated, items }
}

export type InlinePlan = Awaited<ReturnType<typeof prepareInline>>

export async function bindInline(tx: BusinessTransaction, input: Save, plan: NonNullable<InlinePlan>) {
  const { workspaceId, ownerNamespace, userId } = input.scope
  const current = await input.reauthorize?.()
  if (
    !current?.canWrite ||
    current.workspaceId !== workspaceId ||
    current.ownerNamespace !== ownerNamespace ||
    current.userId !== userId ||
    current.workbench !== 'ic'
  )
    revoked()
  for (const { node, media, row, uploadId, fileName } of plan.items) {
    const payload = {
      workspaceId,
      ownerNamespace,
      canvasId: input.canvasId,
      expectedVersion: input.expectedVersion,
      inline: { node, media, uploadId, fileName },
      reservations: { [row.holderId]: { outboxId: row.outboxId, owner: row.owner, token: row.token } },
    }
    await tx.$queryRaw`VALUES (business.bind_ic_canvas_imports(${JSON.stringify(payload)}::jsonb)::text)`
  }
}
