import { isDeepStrictEqual } from 'node:util'
import { parseCny } from './cny.js'
import type { BudgetSummaryFilter } from './usage-store-types.js'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { lockedBudget } from './budget-lock.js'
import { videoByKey } from './budget-access.js'
import { accessFail } from './access-policy.js'
import type { BudgetedCallScope, TextOrder } from './budgeted-call-types.js'
import type { ModelInvocationView } from './mp-005-views.js'
import type { ModelCost } from './model-cost.js'

type Row = Record<string, unknown>
type Scope = { scope: BudgetedCallScope; userId: string }
type Proof = { modelRequestDigest: string; modelInputDigest: string; modelProfileKey: string }

function conflict(): never {
  accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '文本用量与原单不一致', 409, 'text_receipt_mismatch')
}

function matches(row: Row, fields: Row) {
  return Object.entries(fields).every(([key, value]) => row[key] === value)
}

function owner(input: Scope) {
  const { workspaceId, ownerNamespace, projectId, workbench } = input.scope
  return { workspaceId, ownerNamespace, projectId, workbench, userId: input.userId }
}

export async function hasTextKey(db: BusinessModels, keyDigest: string) {
  return !!(await db.textUsageOrder.findUnique({ where: { keyDigest }, select: { id: true } }))
}

function begin(client: ConnectedBusinessClient, order: TextOrder, proof: Proof) {
  const { id, keyDigest, ownerNamespace } = order
  const data = { ...order, requestDigest: proof.modelRequestDigest, inputDigest: proof.modelInputDigest }
  return lockedBudget(client, id, async (tx) => {
    await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${'model:' + keyDigest})::bigint)::text)`
    const prior = await tx.textUsageOrder.findUnique({ where: { keyDigest } })
    if (prior) {
      if (!matches(prior, data) || prior.status === 'rejected') conflict()
      return false
    }
    if (await videoByKey(tx, ownerNamespace, keyDigest)) conflict()
    const existing = await tx.budgetReservation.findFirst({
      where: {
        OR: [{ taskId: id }, { ownerNamespace, metadata: { path: ['modelKeyDigest'], equals: keyDigest } }],
      },
      select: { id: true },
    })
    if (existing) conflict()
    await tx.textUsageOrder.create({ data })
    return true
  })
}

function assertReceipt(row: Row, receipt: ModelInvocationView) {
  const {
    modelId,
    purpose,
    profileKey,
    configVersion,
    inputDigest,
    invocationId,
    usageId,
    providerRequestId,
  } = receipt
  if (
    receipt.provider !== 'bailian' ||
    row.status === 'rejected' ||
    !matches(row, { model: modelId, purpose, profileKey, configVersion, inputDigest })
  )
    conflict()
  if (
    (row.invocationId !== null && row.invocationId !== invocationId) ||
    (row.usageId !== null && row.usageId !== usageId) ||
    (row.providerRequestId !== null && row.providerRequestId !== providerRequestId)
  )
    conflict()
}

function costOf(cost: ModelCost, invocation: ModelInvocationView) {
  return (
    cost.subjectId === invocation.invocationId &&
    cost.usageId === invocation.usageId &&
    cost.subjectKind === 'model_invocation'
  )
}
function estimateFields(invocation: ModelInvocationView) {
  const calculatedCny = invocation.usage?.textDetails?.calculatedFeeCny
  return calculatedCny === undefined ? {} : { calculatedCny }
}

function billing(row: Row, invocation: ModelInvocationView, cost: ModelCost | undefined) {
  const fields = estimateFields(invocation)
  if (!cost) return fields
  if (!costOf(cost, invocation)) conflict()
  if (cost.state === 'pending') return fields
  if (cost.state === 'conflict')
    return { ...fields, costState: 'conflict', chargedCny: null, refundedCny: null }
  if (!cost.chargedCny || row.costState === 'conflict') conflict()
  return {
    ...fields,
    costState: 'confirmed',
    chargedCny: cost.chargedCny.amount,
    ...(cost.refundedCny && { refundedCny: cost.refundedCny.amount }),
  }
}

function isDecimal(v: unknown): v is { toFixed: (digits: number) => string } {
  return typeof v === 'object' && v !== null && 'toFixed' in v && typeof v.toFixed === 'function'
}

function moneyChanged(key: string, prior: unknown, value: string) {
  const micros = (amount: string) => parseCny({ currency: 'CNY', amount })
  const existing = isDecimal(prior) ? prior.toFixed(6) : prior
  if (typeof existing !== 'string') conflict()
  const old = micros(existing),
    incoming = micros(value)
  if (key === 'refundedCny' ? incoming < old : old !== incoming) conflict()
  return old !== incoming
}

function changed(row: Row, data: Row) {
  let dirty = false
  for (const [key, value] of Object.entries(data)) {
    const prior = row[key]
    if (key.endsWith('Cny') && typeof value === 'string' && prior != null) {
      if (moneyChanged(key, prior, value)) dirty = true
    } else if (!isDeepStrictEqual(prior, value)) dirty = true
  }
  return dirty
}

function usageData({ usage, completedAt }: ModelInvocationView) {
  return {
    ...(usage && { usage, totalTokens: usage.totalTokens === undefined ? null : BigInt(usage.totalTokens) }),
    ...(completedAt && { completedAt: new Date(completedAt) }),
  }
}
function observe(
  client: ConnectedBusinessClient,
  id: string,
  input: Scope,
  receipt: ModelInvocationView,
  cost?: ModelCost,
) {
  return lockedBudget(client, id, async (tx) => {
    const entry = await tx.textUsageOrder.findUnique({ where: { id } })
    if (!entry || !matches(entry, owner(input))) conflict()
    assertReceipt(entry, receipt)
    const { invocationId, providerRequestId, usageId, status } = receipt
    if (entry.completedAt && (status === 'pending' || status === 'running')) return
    if (['succeeded', 'failed', 'cancelled'].includes(String(entry.status)) && status !== entry.status)
      conflict()
    const data = {
      invocationId,
      providerRequestId,
      usageId,
      status,
      ...usageData(receipt),
      ...billing(entry, receipt, cost),
    }
    if (changed(entry, data)) await tx.textUsageOrder.update({ where: { id }, data })
  })
}

type TextTotal = {
  orders: number
  pending: number
  confirmed: number
  conflicts: number
  tokenReports: number
  totalTokens: string | null
  estimates: number
  calculatedCny: string | null
  chargedCny: string | null
  refundedCny: string | null
}

async function summary(client: ConnectedBusinessClient, query: BudgetSummaryFilter) {
  const { workspaceId, ownerNamespace, workbench, userId, model, taskId, projectId, visibleProjectIds } =
    query
  const projects = visibleProjectIds?.filter((id) => projectId === undefined || id === projectId)
  if (query.unit || !projects?.length) return
  const groups = await client.textUsageOrder.groupBy({
    by: ['costState'],
    where: {
      workspaceId,
      ownerNamespace,
      workbench,
      userId,
      model,
      id: taskId,
      projectId: { in: projects },
      costState: { not: 'rejected' },
    },
    _count: { _all: true, totalTokens: true, calculatedCny: true },
    _sum: { totalTokens: true, calculatedCny: true, chargedCny: true, refundedCny: true },
  })
  return totalsFor(groups)
}

function totalsFor(groups: Awaited<ReturnType<BusinessModels['textUsageOrder']['groupBy']>>) {
  if (!groups.length) return
  const total: TextTotal = {
    orders: 0,
    pending: 0,
    confirmed: 0,
    conflicts: 0,
    tokenReports: 0,
    totalTokens: null,
    estimates: 0,
    calculatedCny: null,
    chargedCny: null,
    refundedCny: null,
  }
  for (const { costState, _count, _sum } of groups) {
    total.orders += _count._all
    total[costState === 'conflict' ? 'conflicts' : costState] += _count._all
    total.tokenReports += _count.totalTokens
    total.estimates += _count.calculatedCny
    if (_sum.totalTokens !== null)
      total.totalTokens = String(BigInt(total.totalTokens ?? 0) + _sum.totalTokens)
    for (const key of ['chargedCny', 'calculatedCny', 'refundedCny'] as const) {
      const amount = _sum[key]
      if (!amount) continue
      const micros = BigInt((total[key] ?? '0').replace('.', '')) + BigInt(amount.toFixed(6).replace('.', ''))
      total[key] = String(micros / 1000000n) + '.' + String(micros % 1000000n).padStart(6, '0')
    }
  }
  return total
}

export function textUsageStore(client: ConnectedBusinessClient) {
  return {
    summary: (query: BudgetSummaryFilter) => summary(client, query),
    begin: (order: TextOrder, proof: Proof) => begin(client, order, proof),
    observe: (id: string, input: Scope, receipt: ModelInvocationView, cost?: ModelCost) =>
      observe(client, id, input, receipt, cost),
    async find(input: Scope, where: { invocationId: string } | { id: string }) {
      const row = await client.textUsageOrder.findFirst({ where: { ...owner(input), ...where } })
      return typeof row?.id === 'string' ? row.id : null
    },
    async fail(id: string, denied: boolean) {
      await client.textUsageOrder.updateMany({
        where: { id, status: 'pending', invocationId: null },
        data: denied
          ? { status: 'rejected', costState: 'rejected', completedAt: new Date() }
          : { status: 'unknown' },
      })
    },
  }
}
