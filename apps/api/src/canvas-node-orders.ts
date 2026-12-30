import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { CanvasError } from './canvas/errors.ts'
import type { CanvasJsonObject } from './canvas/types.ts'
import { lockActiveRow, activeRow } from './canvas-store-transactions.ts'
import { projectView } from './canvas-store-records.ts'
import { sourceDigest, type OutputOrder } from './canvas-node-writeback.ts'

export type Owner = { workspaceId: string; ownerNamespace: string; userId: string; canvasId: string }
export type Intent = Omit<OutputOrder, 'sourceDigest' | 'taskId'> & {
  projectId: string
  requestKey: string
  sourceVersion: number
  snapshot: CanvasJsonObject
}
export type Order = Owner &
  Intent & {
    id: string
    sourceDigest: string
    taskId: string | null
    appliedVersion: number | null
  }
function conflict(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '任务或节点版本冲突，请核对原单')
}
function read(row: Record<string, unknown> | null): Order {
  if (!row || typeof row.id !== 'string' || !row.snapshot) conflict()
  return row as Order
}

export function canvasNodeOrders(client: ConnectedBusinessClient) {
  return {
    reserve(owner: Owner, input: Intent) {
      return client.$transaction(async (tx) => {
        const { workspaceId, ownerNamespace, canvasId } = owner
        const scope = { workspaceId, ownerNamespace, workbench: 'ic' as const }
        await lockActiveRow(tx, scope, canvasId)
        const current = projectView(await activeRow(tx, scope, canvasId))
        const prior = await tx.canvasNodeOrder.findFirst({
          where: { ...owner, requestKey: input.requestKey },
        })
        if (prior) return sameIntent(prior, input)
        if (current.version !== input.sourceVersion) conflict()
        const node = current.document.nodes.find((n) => n.id === input.nodeId)
        if (
          !node ||
          (node.type === 'config' ? (node.metadata.generationMode ?? 'image') : node.type) !== input.kind
        )
          conflict()
        const digest = sourceDigest(current.document, node.id)
        return read(
          await tx.canvasNodeOrder.create({
            data: { ...owner, ...input, id: randomUUID(), sourceDigest: digest },
          }),
        )
      })
    },
    async pending(owner: Owner) {
      return (
        await client.canvasNodeOrder.findMany({
          where: { ...owner, appliedVersion: null },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      ).map(read)
    },
    async remember(owner: Owner, id: string, taskId: string) {
      const where = { ...owner, id }
      await client.canvasNodeOrder.updateMany({ where: { ...where, taskId: null }, data: { taskId } })
      const order = read(await client.canvasNodeOrder.findFirst({ where }))
      if (order.taskId !== taskId) conflict()
      return order
    },
  }
}

export async function markApplied(
  tx: BusinessTransaction,
  owner: Owner,
  { id, taskId }: { id: string; taskId: string },
  appliedVersion: number,
  appliedOutputs: { assetId: string; versionId: string }[],
) {
  if (!appliedOutputs.length) conflict()
  const updated = await tx.canvasNodeOrder.updateMany({
    where: { ...owner, id, taskId, appliedVersion: null },
    data: { taskId, appliedOutputs, appliedVersion },
  })
  if (updated.count !== 1) conflict()
}

export function lockedOrder(tx: BusinessTransaction, owner: Owner, id: string, taskId: string) {
  return tx.canvasNodeOrder.findFirst({ where: { ...owner, id, taskId } })
}

function sameIntent(prior: Record<string, unknown>, input: Intent) {
  const order = read(prior)
  if (
    order.nodeId !== input.nodeId ||
    order.kind !== input.kind ||
    order.projectId !== input.projectId ||
    !isDeepStrictEqual(order.snapshot, input.snapshot)
  )
    conflict()
  return order
}
