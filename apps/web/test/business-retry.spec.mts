import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { openNarrationSession } from '../lib/narration-api.ts'
import {
  cancelNarrationRemake,
  remakeNarrationGeneration,
  submitNarrationGeneration,
  submitQuotedNarrationGeneration,
} from '../lib/narration-generation-api.ts'
import type { JmRemakePreview } from '../lib/jm-generation-types.ts'
import type { JmTaskBudgetMutationResult } from '../lib/narration-budget-types.ts'
import type { JmTask } from '../lib/narration-types.ts'
import {
  attemptOf,
  generationOf,
  generationResponse,
  requestBodyOf,
} from './support/jm-010-generation-fixtures.mts'

const original = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = original
})

const project = { workspaceId: 'ws', projectId: 'project' }
const task = { id: 'jmt_one', version: 3, round_key: 'one' } as JmTask
function target() {
  return { ...project, taskId: task.id, task, generationVersion: 3, keys: new Map<string, string>() }
}

function sessionStore(): Storage {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: (k) => values.delete(k),
  }
}

function quoted(storage: Storage, current = task, price = 'p1') {
  const amount = { currency: 'CNY', amount: '0.000001' }
  const row = {
    index: 1,
    pricing_status: 'configured',
    estimated_amount: 1,
    estimated_amount_cny: amount,
    can_reserve: true,
    price_version: price,
  }
  const quote = {
    task: current,
    budget: { task_budget_cny: amount, available_amount_cny: amount, rows: [row] },
  } as JmTaskBudgetMutationResult
  return submitQuotedNarrationGeneration(project, current, 1, quote, storage)
}

function conflict() {
  return Response.json({ code: 'JM_GENERATION_CONFLICT', message: '生成请求冲突' }, { status: 409 })
}

for (const version of [3, 4]) {
  test(`JM-010/012 同价冲突后版本 ${version} 先核对原单，不把不同摘要当成功或再次占额`, async () => {
    const storage = sessionStore()
    const writes: string[] = []
    let reads = 0
    globalThis.fetch = async (...args) => {
      if (args[1]?.method === 'GET') {
        reads++
        const attempt = attemptOf({
          idempotencyKey: String(writes[0]),
          status: 'failed',
          versionId: null,
          versionNumber: null,
          artifact: null,
        })
        return Response.json({ status: 'ok', generation: generationOf([attempt]) })
      }
      const key = String(requestBodyOf(args).idempotencyKey)
      writes.push(key)
      if (writes.length === 1) throw new TypeError('lost')
      return key === writes[0] ? conflict() : generationResponse(key)
    }
    await expect(quoted(storage)).rejects.toThrow()
    await expect(quoted(storage)).rejects.toThrow()
    const refreshed = { ...task, version }
    await expect(quoted(storage, refreshed)).rejects.toThrow()
    expect(new Set(writes).size).toBe(1)
    expect(writes).toHaveLength(2)
    expect(reads).toBe(2)
    if (version === 4) {
      const created = await quoted(storage, refreshed)
      expect(created.attempt.idempotencyKey).not.toBe(writes[0])
      expect(writes).toHaveLength(3)
    }
  })
}

test('JM-012 明确核价拒绝后释放旧键，重新确认使用当前人民币报价', async () => {
  const storage = sessionStore()
  const writes: Record<string, unknown>[] = []
  globalThis.fetch = async (...args) => {
    const body = requestBodyOf(args)
    writes.push(body)
    if (writes.length === 1)
      return Response.json({ code: 'JM_BUDGET_REQUEST_CONFLICT', message: '重新核价' }, { status: 409 })
    return generationResponse(String(body.idempotencyKey))
  }
  await expect(quoted(storage)).rejects.toThrow()
  expect(storage.length).toBe(0)
  await quoted(storage, task, 'p2')
  expect(writes.map((body) => body.expectedPriceVersion)).toEqual(['p1', 'p2'])
  expect(writes[0]?.idempotencyKey).not.toBe(writes[1]?.idempotencyKey)
})

test('JM-011 替换冲突查单中断后只查不发，确认无单后可明确新建', async () => {
  const state = target()
  const writes: string[] = []
  let reads = 0
  globalThis.fetch = async (...args) => {
    if (args[1]?.method === 'GET') {
      if (++reads === 1) throw new TypeError('lost')
      return Response.json({ status: 'ok', generation: { ...generationOf(), taskVersion: 3 } })
    }
    const key = String(requestBodyOf(args).idempotencyKey)
    writes.push(key)
    if (writes.length === 1) return conflict()
    const attempt = attemptOf({ mode: 'replace', idempotencyKey: key })
    return Response.json({ status: 'ok', replayed: false, attempt, generation: generationOf([attempt]) })
  }
  const replace = () => submitNarrationGeneration(state, 'replace', 1, 'p1')
  await expect(replace()).rejects.toThrow()
  await expect(replace()).rejects.toThrow()
  expect(writes).toHaveLength(1)
  expect(reads).toBe(2)
  const created = await replace()
  expect(created.attempt.idempotencyKey).not.toBe(writes[0])
  expect(writes).toHaveLength(2)
})

test('JM-011 重做冲突查到进行中的原单，取消后新预览允许新建', async () => {
  const state = target()
  const writes: string[] = []
  const preview = {
    taskId: task.id,
    eligible: true,
    taskVersion: 3,
    segmentIndex: 1,
    previewSignature: 'a',
  } as JmRemakePreview
  globalThis.fetch = async (...args) => {
    if (args[1]?.method === 'GET') {
      const attempt = attemptOf({ mode: 'replace', status: 'running', idempotencyKey: String(writes[0]) })
      return Response.json({
        status: 'ok',
        generation: { ...generationOf([attempt]), activeAttemptId: attempt.attemptId },
      })
    }
    writes.push(String(requestBodyOf(args).idempotencyKey))
    return conflict()
  }
  await expect(remakeNarrationGeneration(state, preview)).rejects.toThrow()
  await expect(remakeNarrationGeneration(state, preview)).rejects.toThrow()
  expect(writes).toHaveLength(1)
  cancelNarrationRemake(state, 1)
  await expect(remakeNarrationGeneration(state, { ...preview, previewSignature: 'b' })).rejects.toThrow()
  expect(writes).toHaveLength(2)
  expect(writes[1]).not.toBe(writes[0])
})

for (const status of [502, 503, 200]) {
  test(`JM-010/012 HTTP ${status} 回执异常后同单只受理一次`, async () => {
    const orders = new Set<string>()
    const state = target()
    let lost = true
    globalThis.fetch = async (...args) => {
      const key = String(requestBodyOf(args).idempotencyKey)
      orders.add(key)
      if (!lost) return generationResponse(key)
      lost = false
      return Response.json({}, { status })
    }
    await expect(submitNarrationGeneration(state, 'generate', 1, 'p1')).rejects.toThrow()
    await submitNarrationGeneration(state, 'generate', 1, 'p1')
    expect(orders.size).toBe(1)
  })
}

test('JM-010 受理断线后刷新版本，核对原单且不重复占额', async () => {
  const storage = sessionStore()
  const orders = new Set<string>()
  globalThis.fetch = async (...args) => {
    if (args[1]?.method === 'GET') {
      const [idempotencyKey] = orders
      if (!idempotencyKey) throw new Error('缺少已受理的合成订单')
      const attempt = attemptOf({ idempotencyKey })
      return Response.json({ status: 'ok', generation: generationOf([attempt]) })
    }
    const key = String(requestBodyOf(args).idempotencyKey)
    const replayed = orders.has(key)
    orders.add(key)
    if (!replayed) throw new TypeError('lost')
    return generationResponse(key)
  }
  await expect(quoted(storage)).rejects.toThrow()
  const result = await quoted(storage, { ...task, version: 4 })
  expect(result.attempt.idempotencyKey).toBe([...orders][0])
  expect(orders.size).toBe(1)
  expect(storage.length).toBe(0)
})

test('JM-012 账号切换和核价不会串单，原账号可恢复', async () => {
  const storage = sessionStore()
  const calls: Record<string, unknown>[] = []
  for (const [actor, price] of [
    ['a', 'p1'],
    ['b', 'p1'],
    ['a', 'p2'],
    ['a', 'p1'],
  ] as const) {
    const fingerprint = createHash('sha256').update(actor).digest('hex')
    const session = openNarrationSession('ws', 'project', fingerprint, () => {})
    globalThis.fetch = async (...args) => {
      if (args[0] === '/api/workbench') return Response.json({ user: { id: actor } })
      calls.push(requestBodyOf(args))
      throw new TypeError('lost')
    }
    try {
      await expect(quoted(storage, task, price)).rejects.toThrow()
    } finally {
      session.release()
    }
  }
  expect(calls.map((c) => c.expectedPriceVersion)).toEqual(['p1', 'p1', 'p2', 'p1'])
  expect(new Set(calls.map((c) => c.idempotencyKey)).size).toBe(3)
  expect(calls[3]?.idempotencyKey).toBe(calls[0]?.idempotencyKey)
})

test('JM-011 预览签名隔离，取消后重新确认使用新键', async () => {
  const state = target()
  const keys: unknown[] = []
  globalThis.fetch = async (...args) => {
    keys.push(requestBodyOf(args).idempotencyKey)
    return new Response(null, { status: 503 })
  }
  for (const previewSignature of ['a', 'a', 'b', 'b']) {
    const preview = {
      taskId: task.id,
      eligible: true,
      taskVersion: 3,
      segmentIndex: 1,
      previewSignature,
    } as JmRemakePreview
    await expect(remakeNarrationGeneration(state, preview)).rejects.toThrow()
    if (keys.length === 3) cancelNarrationRemake(state, 1)
  }
  expect(keys[0]).toBe(keys[1])
  expect(keys[1]).not.toBe(keys[2])
  expect(keys[2]).not.toBe(keys[3])
})

test('JM-010 旧版未绑定账号的键只用于查单，不能代替新确认', async () => {
  const storage = sessionStore()
  storage.setItem('studio-jmt_one-3-1', 'web-gen:old')
  const writes: unknown[] = []
  globalThis.fetch = async (...args) => {
    if (args[1]?.method === 'GET') {
      const attempt = attemptOf({ idempotencyKey: 'web-gen:old' })
      return Response.json({ status: 'ok', generation: generationOf([attempt]) })
    }
    const key = requestBodyOf(args).idempotencyKey
    writes.push(key)
    return generationResponse(String(key))
  }
  const current = { ...task, version: 4 }
  await expect(quoted(storage, current)).rejects.toThrow()
  expect(writes).toEqual([])
  await quoted(storage, current)
  expect(writes).toHaveLength(1)
  expect(writes[0]).not.toBe('web-gen:old')
})

test('JM-010 账号已切换时不发起付费请求', async () => {
  const losses: string[] = []
  const actor = createHash('sha256').update('a').digest('hex')
  const session = openNarrationSession('ws', 'project', actor, (reason) => losses.push(reason))
  let writes = 0
  globalThis.fetch = async (_, init) => {
    if (init?.method === 'POST') writes++
    return Response.json({ user: { id: 'b' } })
  }
  try {
    await expect(quoted(sessionStore())).rejects.toThrow()
    expect(losses).toEqual(['changed'])
    expect(writes).toBe(0)
  } finally {
    session.release()
  }
})

test('JM-010/011 替换断线隔离工作空间、项目、任务、轮次、段号和生成模式', async () => {
  const state = target()
  const keys: unknown[] = []
  globalThis.fetch = async (...args) => {
    keys.push(requestBodyOf(args).idempotencyKey)
    throw new TypeError('lost')
  }
  for (const change of [
    {},
    { workspaceId: 'other' },
    { projectId: 'other' },
    { taskId: 'other' },
    { task: { ...task, round_key: 'two' } },
  ]) {
    await expect(submitNarrationGeneration({ ...state, ...change }, 'replace', 1)).rejects.toThrow()
  }
  await expect(submitNarrationGeneration(state, 'replace', 2)).rejects.toThrow()
  await expect(submitNarrationGeneration(state, 'generate', 1)).rejects.toThrow()
  await expect(submitNarrationGeneration(state, 'replace', 1)).rejects.toThrow()
  expect(new Set(keys).size).toBe(7)
  expect(keys.at(-1)).toBe(keys[0])
})
