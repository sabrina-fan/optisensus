import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stopStudioCreationRun } from '../lib/book-studio-creation-batch-client.ts'

test('CY-015 停止单条运行沿用图书请求，校验原单、权限与停止中的回执', async (t) => {
  const base = '/api/workbench/workspaces/ws/workbenches/cy/books'
  const receipt = { status: 'ok', stage: 'stopping', runId: 'bcr_1', requested: true }
  const responses = [
    Response.json(receipt, { status: 202 }),
    Response.json({ ...receipt, requested: false }, { status: 202 }),
    Response.json({ ...receipt, runId: 'bcr_2' }, { status: 202 }),
    Response.json({ ...receipt, stage: 'completed' }, { status: 202 }),
    Response.json({ code: 'ROLE_FORBIDDEN', message: '没有写入权限' }, { status: 403 }),
  ]
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    assert.equal(init.method, 'POST')
    assert.equal(init.credentials, 'same-origin')
    assert.equal(init.body, '{}')
    return responses.shift()!
  })
  const stop = () => stopStudioCreationRun(base, 'book-1', 'bcr_1')
  assert.deepEqual(await stopStudioCreationRun(base, 'book-1', 'bcr_1'), { runId: 'bcr_1', requested: true })
  assert.deepEqual(await stopStudioCreationRun(base, 'book-1', 'bcr_1'), { runId: 'bcr_1', requested: false })
  await assert.rejects(stop(), { code: 'BOOK_CREATION_RESPONSE_INVALID' })
  await assert.rejects(stop(), { code: 'BOOK_CREATION_RESPONSE_INVALID' })
  await assert.rejects(stop(), { code: 'ROLE_FORBIDDEN' })
  assert.deepEqual(requests, Array(5).fill(base + '/book-1/creation/runs/bcr_1/stop'))
})
