import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseModelUsage } from '../lib/model-usage.ts'
test('MP-COST 文本用量保留明确零并拒绝矛盾分项或非计量字段', () => {
  const textDetails = {
    meteredAt: '2026-12-30T05:00:00.000Z',
    cachedInputTokens: 0,
    uncachedInputTokens: 43,
    reasoningTokens: 10,
    nonReasoningOutputTokens: 3,
    tariffVersion: 'rate-v1',
    tariffBand: 'off_peak',
    inputRateCny: '1.000000',
    cacheRateCny: '0.020000',
    outputRateCny: '4.000000',
    calculatedFeeCny: '0.000095',
  }
  const receipt = { inputTokens: 43, outputTokens: 13, totalTokens: 56, textDetails }
  assert.deepEqual(parseModelUsage(receipt), receipt)
  for (const change of [
    { cachedInputTokens: 3 },
    { reasoningTokens: -1 },
    { meteredAt: 'bad' },
    { inputRateCny: -1 },
    { content: 'private' },
  ]) {
    assert.equal(parseModelUsage({ ...receipt, textDetails: { ...textDetails, ...change } }), undefined)
  }
})
