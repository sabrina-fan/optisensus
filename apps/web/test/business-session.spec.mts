import { expect, test } from '@playwright/test'
import { cnyFromMicros } from '../lib/cny.ts'
import { createNarrationApi, openNarrationSession } from '../lib/narration-api.ts'
import type { JmTaskBudgetMutationResult } from '../lib/narration-budget-types.ts'
import { emptyNarrationForm } from '../lib/narration-form.ts'
import { sha256HexOf } from '../lib/upload-stream.ts'
import { taskFixture, writeResult } from './support/jm-007-tour-model-fixtures.mts'

const task = writeResult().task
const quote = {
  task,
  budget: {
    task_budget_cny: cnyFromMicros(task.budget),
    available_amount_cny: cnyFromMicros(task.budget - task.spent),
    rows: [
      {
        index: 1,
        pricing_status: 'configured',
        estimated_amount: 1,
        estimated_amount_cny: cnyFromMicros(1),
        can_reserve: true,
      },
    ],
  },
} as JmTaskBudgetMutationResult
const form = { ...emptyNarrationForm(), name: '合成口播', budgetCny: '1' }
const originalFetch = globalThis.fetch

function open(project = task.projectId, actor = 'alice') {
  return openNarrationSession('space', project, sha256HexOf(new TextEncoder().encode(actor)), () => {})
}

function recordRequests(actor = 'alice') {
  const requests: string[] = []
  globalThis.fetch = async (url, init) => {
    const path = url instanceof Request ? url.url : String(url)
    if (path === '/api/workbench') return Response.json({ user: { id: actor } })
    requests.push((init?.method ?? 'GET') + ' ' + path)
    return Response.json({ status: 'ok', tasks: [], task: taskFixture() })
  }
  return requests
}

test.afterEach(() => {
  globalThis.fetch = originalFetch
})

for (const change of ['释放', '同路径重绑', '切换项目', '切换账号']) {
  test('JM-001 ' + change + '后旧 API 不再发送读写请求', async () => {
    const requests = recordRequests(change === '切换账号' ? 'bob' : 'alice')
    const session = open()
    const api = createNarrationApi('space', task.projectId)
    const project = change === '切换项目' ? 'other' : task.projectId
    const next = change === '释放' ? undefined : open(project, change === '切换账号' ? 'bob' : 'alice')
    if (!next) session.release()
    try {
      const results = await Promise.allSettled([
        api.check(task),
        api.list(),
        api.load(),
        api.task(task.id),
        api.save(null, form, []),
        api.segments(task, []),
        api.plan(task),
        api.apply(task, 'library'),
        api.budget(task.id),
        api.generation(task.id),
        api.submit(task, 1, quote),
        api.finals(task.id),
        api.readGrant(task.id, 'composition', 'preview'),
        api.editScript(task),
      ])
      expect(requests).toEqual([])
      expect(results.every((result) => result.status === 'rejected')).toBe(true)
      session.release()
      if (next) await expect(createNarrationApi('space', project).list()).resolves.toEqual([])
    } finally {
      session.release()
      next?.release()
    }
  })
}

test('JM-001 重绑后迟到的列表不能返回给调用方，核验中的写入不能发出', async () => {
  const session = open()
  const api = createNarrationApi('space', task.projectId)
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  let writes = 0
  globalThis.fetch = async (_url, init) => {
    if (init?.method === 'POST') writes++
    await gate
    return Response.json({ status: 'ok', tasks: [], user: { id: 'alice' } })
  }
  const pending = [api.list(), api.check(task)]
  const next = open()
  try {
    resume()
    const results = await Promise.allSettled(pending)
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected'])
    expect(writes).toBe(0)
  } finally {
    session.release()
    next.release()
  }
})

test('JM-001 并发新建只提交一次，结束后可以再次新建', async () => {
  const requests = recordRequests()
  const api = createNarrationApi('space', task.projectId)
  const create = () => api.save(null, { ...form }, [])
  const results = await Promise.allSettled([create(), create()])
  expect(requests).toEqual([expect.stringMatching(/^POST .*\/tasks$/u)])
  expect(results[0]).toMatchObject({ status: 'fulfilled', value: { id: task.id } })
  await create()
  expect(requests).toHaveLength(2)
})

test('JM-001 同段报价并发提交只发一次，失败后不自动重试', async () => {
  const requests = recordRequests()
  const session = open()
  const api = createNarrationApi('space', task.projectId)
  try {
    const submit = () => api.submit(task, 1, quote)
    const results = await Promise.allSettled([submit(), submit()])
    expect(requests).toEqual([expect.stringMatching(/^POST .*\/submit$/u)])
    expect(results.every((result) => result.status === 'rejected')).toBe(true)
    await expect(submit()).rejects.toMatchObject({ code: 'JM_GENERATION_RESPONSE_INVALID' })
    expect(requests).toHaveLength(2)
  } finally {
    session.release()
  }
})
