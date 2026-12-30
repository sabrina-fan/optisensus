import { expect, test } from '@playwright/test'
import { narration, submissions } from '../lib/business-api/jm.ts'
import type { JmTaskBudgetMutationResult } from '../lib/narration-budget-types.ts'
import { attemptOf, generationOf, requestBodyOf } from './support/jm-010-generation-fixtures.mts'
import { writeResult } from './support/jm-007-tour-model-fixtures.mts'

const original = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = original
})

const base = '/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks/jmt_one'

function quoteFixture(task: ReturnType<typeof writeResult>['task']): JmTaskBudgetMutationResult {
  const money = { currency: 'CNY', amount: '0.000500' }
  const row = {
    index: 1,
    price_version: 'current',
    can_reserve: true,
    pricing_status: 'configured',
    estimated_amount: 500,
    estimated_amount_cny: money,
  }
  return {
    task,
    budget: {
      task_budget_cny: money,
      available_amount_cny: money,
      rows: [{ ...row, index: 2, price_version: 'other', can_reserve: false }, row],
    },
  } as JmTaskBudgetMutationResult
}

function brokenReceiptFetch(calls: unknown[], state: { key: string }) {
  return async (...args: Parameters<typeof fetch>) => {
    const body = requestBodyOf(args)
    calls.push([args[0], args[1]?.method, body])
    if (args[1]?.method === 'POST') {
      state.key = String(body.idempotencyKey)
      throw new TypeError('回执断线')
    }
    const attempt = attemptOf({ idempotencyKey: state.key })
    return Response.json({ status: 'ok', generation: generationOf([attempt]) })
  }
}

test('JM-009/010/011 旧报价不写入，按本段报价派单，丢回执重开只读原单', async () => {
  const task = { ...writeResult().task, id: 'jmt_one', projectId: 'p', version: 3 }
  const quote = quoteFixture(task)
  const calls: unknown[] = []
  const state = { key: '' }
  globalThis.fetch = brokenReceiptFetch(calls, state)
  const storage = sessionStorage
  const submit = (version: number, index: number) =>
    submissions.submitQuotedNarrationGeneration(
      { workspaceId: 'w', projectId: 'p' },
      { ...task, version },
      index,
      quote,
      storage,
    )
  const size = storage.length
  await expect(submit(4, 1)).rejects.toThrow(/刷新报价/u)
  await expect(submit(3, 2)).rejects.toThrow(/不可预留/u)
  expect(calls).toEqual([])
  await expect(submit(3, 1)).rejects.toMatchObject({ code: 'JM_GENERATION_UNAVAILABLE' })
  expect(storage.length).toBe(size + 1)
  quote.task = { ...task, version: 4 }
  const result = await submit(4, 1)
  const key = state.key
  expect(key).toMatch(/^web-gen:/u)
  expect(calls).toEqual([
    [
      base + '/generation/submit',
      'POST',
      { expectedVersion: 3, expectedPriceVersion: 'current', segmentIndex: 1, idempotencyKey: key },
    ],
    [base + '/generation', 'GET', {}],
  ])
  expect(result).toMatchObject({
    replayed: true,
    attempt: {
      idempotencyKey: key,
      providerRequestId: 'provider-1',
      artifact: { platformVersionId: 'av_generated' },
    },
  })
  expect(storage.length).toBe(size)
})

test('JM-014 独立入口按指定成片区分预览与下载授权', async () => {
  const api = narration.createNarrationApi('w', 'p')
  const calls: unknown[] = []
  globalThis.fetch = async (...args) => {
    const body = requestBodyOf(args)
    calls.push([args[0], args[1]?.method, body])
    return Response.json({
      status: 'ok',
      grant: {
        method: 'GET',
        purpose: body.purpose,
        url: '/media',
        versionId: 'v2',
        expiresAt: '2099-01-01T00:00:00Z',
      },
    })
  }
  for (const purpose of ['preview', 'download'] as const) {
    await expect(api.readGrant('jmt_one', 'c2', purpose)).resolves.toMatchObject({ versionId: 'v2' })
  }
  const url = base + '/final-compositions/c2/read-grants'
  expect(calls).toEqual([
    [url, 'POST', { purpose: 'preview' }],
    [url, 'POST', { purpose: 'transfer' }],
  ])
})
