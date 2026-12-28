import assert from 'node:assert/strict'
import { GET_NODE_TOOL, createIcCanvas, createIcGrant, runBody } from './support/qa-ai-egress-matrix.mts'
import {
  addedReservations,
  assertMetering,
  assertRedacted,
  expectError,
  expectVendorCall,
} from './qa-ic-ai-runtime-assertions.mts'
import type { QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { plainReply, type JsonRecord } from './qa-ic-ai-runtime-types.mts'

export async function runNativeFallbackScenario(
  runtime: QaAiRuntime,
  diagnostic: (line: string) => void,
): Promise<void> {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvasId)
  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  runtime.vendor.script(plainReply('__CANVAS_AGENT_JSON_FALLBACK__'))
  const request = {
    ...runBody(runtime.profileKey, '生成一张图片'),
    grantId,
    idempotencyKey: 'qa-ic-ai-native-fallback',
    toolMode: 'native',
  }
  const first = await runtime.runAssistant(canvasId, request)
  expectError(first, 422, 'ASSISTANT_INVOCATION_FAILED')
  assert.equal(runtime.vendor.calls.length - callsBefore, 1, '原生回退信号不得触发第二次供应商请求')
  expectVendorCall(runtime, runtime.vendor.calls[callsBefore], '回退信号首次请求')
  const fallbackBody = runtime.vendor.calls[callsBefore]!.body!
  assert.deepEqual(fallbackBody.tools, [{ type: 'function', function: GET_NODE_TOOL }])
  assert.equal(fallbackBody.tool_choice, 'auto')
  const afterFirst = await runtime.summary()
  const firstAdded = await assertMetering(runtime, before, afterFirst, 1)
  const retry = await runtime.runAssistant(canvasId, request)
  expectError(retry, 422, 'ASSISTANT_INVOCATION_FAILED')
  assert.equal(runtime.vendor.calls.length - callsBefore, 1, '同键重试不得再次送达供应商')
  const afterRetry = await runtime.summary()
  assert.deepEqual(addedReservations(runtime, afterFirst, afterRetry), [], '同键重试不得新增预留')
  assert.equal(afterRetry.totals.settledAmount, afterFirst.totals.settledAmount)
  assert.equal(afterRetry.counts.ledgerEntries, afterFirst.counts.ledgerEntries)
  assertRedacted(runtime, [first, retry], '回退信号响应')
  diagnostic(
    JSON.stringify({
      status: first.status,
      code: (first.body as JsonRecord).code,
      supplierRequests: 1,
      retries: 1,
      reservations: firstAdded.length,
    }),
  )
}
