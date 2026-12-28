import assert from 'node:assert/strict'
import { assertNoInternalLeak } from './support/canvas-assistant-http.mts'
import type { ApiResponse } from './support/identity-http-client.mts'
import type { QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import type { BusinessSummary, JsonRecord, VendorCall } from './qa-ic-ai-runtime-types.mts'

export function expectError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  assert.equal((response.body as JsonRecord).code, code, response.text)
  assert.deepEqual(Object.keys(response.body as object).sort(), ['code', 'message'], response.text)
}

export function expectVendorCall(runtime: QaAiRuntime, call: VendorCall | undefined, label: string): void {
  assert.ok(call, `${label} 缺少供应商请求`)
  assert.equal(call.accepted, true, `${label} 请求未按合成凭据送达模拟百炼`)
  assert.equal(call.method, 'POST', `${label} 方法不符`)
  assert.equal(call.path, '/chat/completions', `${label} 路径不符`)
  assert.equal(call.authorization, `Bearer ${runtime.vendor.secret}`, `${label} 鉴权方式不符`)
  assert.ok(call.body, `${label} 请求体为空`)
  assert.equal(call.body.model, runtime.modelId, `${label} 模型不符`)
}

export function addedReservations(
  runtime: QaAiRuntime,
  before: BusinessSummary,
  after: BusinessSummary,
): BusinessSummary['reservations'] {
  const existing = new Set(before.reservations.map((row) => row.id))
  return after.reservations.filter((row) => !existing.has(row.id) && row.model === runtime.modelId)
}

function assertReservationFields(reservation: BusinessSummary['reservations'][number]): void {
  assert.equal(reservation.unit, 'total_tokens')
  assert.equal(reservation.status, 'reserved')
  assert.equal(reservation.estimatedAmount, 100)
  assert.equal(reservation.measuredQuantity, null)
  assert.equal(reservation.settledAmount, 0)
  assert.equal(reservation.releaseReason, null)
}

function assertReservationLedger(
  after: BusinessSummary,
  reservation: BusinessSummary['reservations'][number],
): void {
  const entries = after.ledgerEntries.filter((entry) => entry.reservationId === reservation.id)
  assert.deepEqual(entries.map((entry) => entry.kind).sort(), ['reserve', 'review'])
  const reserve = entries.find((entry) => entry.kind === 'reserve')
  const review = entries.find((entry) => entry.kind === 'review')
  assert.equal(reserve?.reservedDelta, 100)
  assert.equal(reserve?.settledDelta, 0)
  assert.equal(review?.reason, 'platform_usage_unknown')
  assert.equal(review?.reservedDelta, 0)
  assert.equal(review?.settledDelta, 0)
}

function assertReservation(
  after: BusinessSummary,
  reservation: BusinessSummary['reservations'][number],
): void {
  assertReservationFields(reservation)
  assertReservationLedger(after, reservation)
}

function assertBudgetDelta(
  before: BusinessSummary,
  after: BusinessSummary,
  expectedCalls: number,
  modelId: string,
): void {
  const findAccount = (summary: BusinessSummary) =>
    summary.accounts.find((row) => row.model === modelId && row.unit === 'total_tokens')
  const accountBefore = findAccount(before)
  const accountAfter = findAccount(after)
  assert.ok(accountBefore && accountAfter, '缺少测试模型预算账户')
  assert.equal(accountAfter.reservedAmount - accountBefore.reservedAmount, expectedCalls * 100)
  assert.equal(accountAfter.settledAmount, accountBefore.settledAmount)
  assert.equal(after.totals.settledAmount, before.totals.settledAmount)
  assert.equal(after.totals.reservedAmount - before.totals.reservedAmount, expectedCalls * 100)
  assert.equal(before.totals.availableAmount - after.totals.availableAmount, expectedCalls * 100)
  assert.equal(after.counts.reservations - before.counts.reservations, expectedCalls)
  assert.equal(after.counts.ledgerEntries - before.counts.ledgerEntries, expectedCalls * 2)
}

function assertReceipt(receipt: JsonRecord, usageId: string): void {
  assert.equal(receipt.usageId, usageId)
  assert.equal(receipt.provider, 'bailian')
  assert.equal(receipt.outcome, 'succeeded')
  assert.equal(typeof receipt.providerRequestId, 'string')
}

function assertMeasuredTokens(detail: JsonRecord): void {
  const totals = detail.totals as { unit: string; measured: number | null; unknownCount: number }[]
  const measured = (unit: string) => totals.find((row) => row.unit === unit)
  assert.equal(measured('input_tokens')?.measured, 4)
  assert.equal(measured('output_tokens')?.measured, 2)
  assert.equal(measured('total_tokens')?.measured, 6)
  assert.equal(measured('total_tokens')?.unknownCount, 0)
}

async function assertUsageDetail(runtime: QaAiRuntime, usageId: string | null): Promise<void> {
  assert.ok(usageId)
  const detail = await runtime.platformUsageDetail(usageId)
  assert.equal(detail.subjectKind, 'model_invocation')
  assert.equal(typeof detail.subjectId, 'string')
  assert.equal(detail.state, 'unknown', '未确认供应商费用的用量不得冒充已结清')
  assert.equal(detail.quantity, 0)
  const receipts = detail.receipts
  assert.ok(Array.isArray(receipts) && receipts.length === 1, '中台应只保留一份模型用量回执')
  assertReceipt(receipts[0] as JsonRecord, usageId)
  assertMeasuredTokens(detail)
}

export async function assertMetering(
  runtime: QaAiRuntime,
  before: BusinessSummary,
  after: BusinessSummary,
  expectedCalls: number,
) {
  const added = addedReservations(runtime, before, after)
  assert.equal(added.length, expectedCalls, '每次真实模型调用应恰有一条业务预留')
  const usageIds = added.map((row) => row.usageId)
  for (const usageId of usageIds) assert.equal(typeof usageId, 'string', '预留缺少中台用量关联')
  assert.equal(new Set(usageIds).size, expectedCalls, '不同模型调用不得复用同一用量 ID')
  for (const reservation of added) assertReservation(after, reservation)
  assertBudgetDelta(before, after, expectedCalls, runtime.modelId)
  for (const usageId of usageIds) await assertUsageDetail(runtime, usageId)
  return added
}

const FORBIDDEN_KEYS = new Set([
  'authorization',
  'credentialAlias',
  'namespace',
  'ownerNamespace',
  'owner_namespace',
  'secret',
  'tokenHash',
  'signature',
  'privateKey',
  'cookie',
])

function forbiddenTexts(runtime: QaAiRuntime): string[] {
  return [
    runtime.vendor.secret,
    runtime.credentialKey,
    runtime.credentialAlias,
    runtime.group.namespace,
    runtime.gatewayUrl,
    runtime.platformUrl,
    runtime.businessUrl,
    'authorization',
    'Authorization',
    'Bearer ',
    'ownerNamespace',
    'owner_namespace',
    'credentialAlias',
    'BEGIN PRIVATE KEY',
  ]
}

function scanKeys(value: unknown, path: string, label: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanKeys(item, `${path}[${index}]`, label))
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, nested] of Object.entries(value)) {
    assert.ok(!FORBIDDEN_KEYS.has(key), `${label} 在 ${path}.${key} 泄露内部字段`)
    scanKeys(nested, `${path}.${key}`, label)
  }
}

export function assertRedacted(runtime: QaAiRuntime, responses: ApiResponse[], label: string): void {
  const texts = forbiddenTexts(runtime)
  for (const [index, response] of responses.entries()) {
    assertNoInternalLeak(response, [runtime.vendor.secret, runtime.credentialAlias])
    for (const text of texts) {
      assert.ok(!response.text.includes(text), `${label}[${index}] 泄露受限内容 ${text}`)
    }
    scanKeys(response.body, `${label}[${index}]`, label)
  }
}
