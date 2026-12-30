import { isDeepStrictEqual } from 'node:util'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { accessFail, isIdentifier } from './access-policy.js'
import type { ModelCallContext } from './model-gateway-scope.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { isRecord } from './mp-005-contract-base.ts'

type OutputLink = { readonly assetId: string; readonly version: Record<string, unknown> }

export type GenerationReceipt = {
  owner: Pick<ModelCallContext, 'scope' | 'userId'>
  invocation: ModelInvocationView
  kind: 'image' | 'video' | 'workflow' | undefined
  registered: readonly OutputLink[]
  // 按任意编号查询不构成领取他人历史的凭据。
  source: 'submit' | 'recover' | 'collect'
  videoReview?: boolean
}

function receiptState(status: ModelInvocationView['status']) {
  if (status === 'succeeded' || status === 'failed' || status === 'cancelled') return status
  return 'pending'
}

function unconfirmed(row: Record<string, unknown>) {
  if (row.status === 'reserved' || row.reviewStatus === 'review_required' || row.reviewStatus === 'reviewed')
    return true
  if (!isRecord(row.metadata) || row.metadata.meterOnly !== true) return false
  const cost = row.metadata.cost
  return !isRecord(cost) || cost.state !== 'confirmed' || !cost.chargedCny
}

async function pendingReview(tx: BusinessModels, receipt: GenerationReceipt) {
  if (receipt.videoReview !== undefined) return receipt.videoReview
  const { invocation, owner } = receipt
  if (!invocation.usageId) return invocation.status === 'succeeded'
  const rows = await tx.budgetReservation.findMany({
    where: { ...owner.scope, userId: owner.userId, usageId: invocation.usageId },
    select: { status: true, reviewStatus: true, metadata: true },
  })
  return rows.some(unconfirmed)
}

function output({ assetId, version }: OutputLink) {
  if (!isIdentifier(assetId) || !isIdentifier(version.versionId)) return conflict()
  return { assetId, versionId: version.versionId }
}

function conflict(): never {
  accessFail('GENERATION_HISTORY_CONFLICT', '原单记录不一致，请核对原单', 409, 'generation_receipt_changed')
}

function ownerKey({ invocation, owner, kind }: GenerationReceipt) {
  const { workspaceId, ownerNamespace, projectId } = owner.scope
  return {
    id: invocation.invocationId,
    workspaceId,
    ownerNamespace,
    projectId,
    userId: owner.userId,
    kind,
    model: invocation.modelId,
  }
}

type ReceiptFields = {
  state: ReturnType<typeof receiptState>
  outputs: ReturnType<typeof output>[]
  pendingReview: boolean
}

function matches(row: Record<string, unknown>, fields: ReceiptFields) {
  return row.state === fields.state && isDeepStrictEqual(row.outputs, fields.outputs)
}

function needsUpdate(row: Record<string, unknown>, fields: ReceiptFields) {
  if (fields.state === 'pending') return false
  if (row.state === 'pending') return true
  if (!matches(row, fields)) conflict()
  return row.pendingReview !== fields.pendingReview
}

async function insertReceipt(tx: BusinessModels, receipt: GenerationReceipt, fields: ReceiptFields) {
  if (receipt.source === 'collect') return false
  const createdAt = new Date(receipt.invocation.createdAt)
  const added = await tx.generationHistory.createMany({
    data: [{ ...ownerKey(receipt), ...fields, createdAt }],
    skipDuplicates: true,
  })
  return added.count > 0
}

async function write(tx: BusinessModels, receipt: GenerationReceipt) {
  const key = ownerKey(receipt)
  const state = receiptState(receipt.invocation.status)
  const outputs = receipt.registered.map(output)
  const review = state === 'pending' || (await pendingReview(tx, receipt))
  const fields: ReceiptFields = { state, outputs, pendingReview: review }
  if (await insertReceipt(tx, receipt, fields)) return
  // 只推进同一原单的状态，重放绝不重置个人隐藏、项目回收或审计。
  const row = await tx.generationHistory.findFirst({ where: key })
  if (!row) {
    if (receipt.source === 'collect') return
    conflict()
  }
  if (!needsUpdate(row, fields)) return
  const result = await tx.generationHistory.updateMany({
    where: { ...key, version: row.version },
    data: { ...fields, version: { increment: 1 } },
  })
  if (result.count === 0) {
    const raced = await tx.generationHistory.findFirst({ where: key })
    if (raced?.pendingReview !== review || !matches(raced, fields)) conflict()
  }
}

export async function saveGenerationReceipt(client: ConnectedBusinessClient, receipt: GenerationReceipt) {
  if (receipt.owner.scope.workbench !== 'ic' || !receipt.kind || receipt.kind === 'workflow') return
  await client.$transaction((tx) => write(tx, receipt))
}
