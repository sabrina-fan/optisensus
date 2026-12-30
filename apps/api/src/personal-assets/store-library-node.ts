import type { BusinessTransaction } from '@optisensus/database'
import { CanvasError } from '../canvas/index.js'
import { PersonalAssetError } from '../personal-assets/errors.js'
import { lockPersonalScope } from '../personal-assets/store-locks.js'
import type { PersonalAssetScope, PersonalAssetEntryWrite } from '../personal-assets/types.js'
import { withHoldLease, writeHoldInTransaction } from '../hold-outbox.js'
import type { CanvasReservation } from '../canvas-hold-reservations.js'
function conflict(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_CONFLICT')
}
function stale(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布版本已变化')
}
export const sourceLength = 18
const nonceLength = 32
export class Replay extends Error {
  readonly id: string
  constructor(id: string) {
    super()
    this.id = id
  }
}

export async function lockLibraryNode(
  tx: BusinessTransaction,
  request: { scope: PersonalAssetScope; canvasId: string; nodeId: string },
  version: number,
  entry: PersonalAssetEntryWrite,
  hold?: CanvasReservation,
) {
  const { scope, canvasId, nodeId } = request
  const { workspaceId, ownerNamespace } = scope
  const [target] = await tx.$queryRaw<{ column1: boolean }[]>`VALUES (business.lock_ic_reference_target(
 ${workspaceId},${ownerNamespace},${canvasId},${version}::integer,${nodeId}))`
  if (!target?.column1) stale()
  await lockPersonalScope(tx, scope)
  const prior = await tx.personalAsset.findFirst({
    where: { ...scope, id: { startsWith: entry.entryId.slice(0, -sourceLength - nonceLength) } },
  })
  if (prior) {
    if (
      typeof prior.id !== 'string' ||
      prior.status !== 'active' ||
      !prior.id.startsWith(entry.entryId.slice(0, -nonceLength))
    )
      conflict()
    throw new Replay(prior.id)
  }
  if (!hold) return
  await settleHold(tx, request, hold)
}
async function settleHold(
  tx: BusinessTransaction,
  request: { scope: PersonalAssetScope; canvasId: string },
  hold: CanvasReservation,
) {
  const {
    canvasId,
    scope: { workspaceId, ownerNamespace },
  } = request
  const origin = await tx.assetReference.findFirst({
    where: {
      workspaceId,
      ownerNamespace,
      projectId: canvasId,
      platformVersionId: hold.platformVersionId,
      state: 'active',
    },
  })
  if (
    !origin ||
    !(await tx.asset.findFirst({
      where: { workspaceId, ownerNamespace, id: origin.assetId, status: 'active' },
    }))
  )
    conflict()
  const key = {
    operation: 'release',
    id: hold.outboxId,
    workspaceId,
    ownerNamespace,
    holderId: hold.holderId,
    platformVersionId: hold.platformVersionId,
  }
  const done = await withHoldLease(
    () => writeHoldInTransaction(tx.assetHoldOutbox, key, hold, { kind: 'done', now: new Date() }),
    false,
  )
  if (!done) conflict()
}
