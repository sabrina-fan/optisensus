import assert from 'node:assert/strict'
import { createIcCanvas, createIcGrant, runBody } from './support/qa-ai-egress-matrix.mts'
import { assertMetering, assertRedacted, expectError } from './qa-ic-ai-runtime-assertions.mts'
import type { QaAiRuntime } from './qa-ic-ai-runtime-fixture.mts'
import { plainReply, type JsonRecord } from './qa-ic-ai-runtime-types.mts'

export async function runRevokeScenario(
  runtime: QaAiRuntime,
  diagnostic: (line: string) => void,
): Promise<void> {
  const canvasId = await createIcCanvas(runtime.ctx, runtime.group)
  const grantId = await createIcGrant(runtime.ctx, runtime.group, canvasId)
  const before = await runtime.summary()
  const callsBefore = runtime.vendor.calls.length
  runtime.vendor.script(plainReply('已授权回复'))
  const allowedRequest = {
    ...runBody(runtime.profileKey, '说明画布'),
    grantId,
    idempotencyKey: 'qa-ic-ai-before-revoke',
    toolMode: 'native',
  }
  const allowed = await runtime.runAssistant(canvasId, allowedRequest)
  assert.equal(allowed.status, 200, allowed.text)
  assert.equal((allowed.body as JsonRecord).reply, '已授权回复')
  assert.equal(runtime.vendor.calls.length - callsBefore, 1)
  const afterAllowed = await runtime.summary()
  const added = await assertMetering(runtime, before, afterAllowed, 1)
  const revoked = await runtime.revokeGrant(canvasId, grantId)
  assert.equal(revoked.status, 200, revoked.text)
  assert.equal(((revoked.body as JsonRecord).grant as JsonRecord).status, 'revoked')
  const callsAtRevoke = runtime.vendor.calls.length
  const summaryAtRevoke = await runtime.summary()
  const denied = await runtime.runAssistant(canvasId, {
    ...runBody(runtime.profileKey, '继续说明'),
    grantId,
    idempotencyKey: 'qa-ic-ai-after-revoke',
    toolMode: 'native',
  })
  expectError(denied, 403, 'ASSISTANT_GRANT_REVOKED')
  const replayed = await runtime.runAssistant(canvasId, allowedRequest)
  expectError(replayed, 403, 'ASSISTANT_GRANT_REVOKED')
  assert.equal(runtime.vendor.calls.length, callsAtRevoke, '撤权后的拒绝请求不得产生供应商出站')
  const summaryAfterDenied = await runtime.summary()
  assert.deepEqual(summaryAfterDenied, summaryAtRevoke, '撤权后的拒绝请求不得写入预算或账本')
  assertRedacted(runtime, [allowed, denied, replayed], '撤权响应')
  diagnostic(
    JSON.stringify({
      allowedStatus: allowed.status,
      deniedStatus: denied.status,
      replayStatus: replayed.status,
      supplierRequestsAfterRevoke: runtime.vendor.calls.length - callsAtRevoke,
      reservations: added.length,
    }),
  )
}
