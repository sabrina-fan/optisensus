import assert from 'node:assert/strict'
import { test } from '@playwright/test'
import * as jm from '../lib/business-api/jm.ts'
import { mutationFixture } from './support/jm-008-reference-model-fixtures.mts'

const originalFetch = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = originalFetch
})

const file = new File(['abc'], 'product.png', { type: 'image/png' })
const input = {
  workspaceId: 'w',
  projectId: 'p',
  taskId: 'jmt_1',
  expectedVersion: 11,
  role: 'product',
  file,
  crop: { x: 0, y: 1, width: 8, height: 6 },
  trim: null,
} as const
const uploads =
  '/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks/jmt_1/references/product/uploads'
const expiresAt = new Date(Date.now() + 300_000).toISOString()
const url = 'https://assets.test/upload/up_1'
const ticket = {
  role: 'product',
  uploadId: 'up_1',
  status: 'pending',
  fileName: 'product.png',
  contentType: 'image/png',
  byteSize: 3,
  partSizeBytes: 2,
  partCount: 2,
  uploadedParts: [],
  expiresAt,
  graceUntil: expiresAt,
  uploadGrant: { url, method: 'PUT', expiresAt },
}

test('JM-008 同一次操作并发执行仅上传一次，确认即绑定，保留裁切、版本和进度', async () => {
  const requests: unknown[] = []
  const progress: number[][] = []
  globalThis.fetch = async (path, init = {}) => {
    const body: unknown =
      typeof init.body === 'string' ? JSON.parse(init.body) : await new Response(init.body).text()
    requests.push([init.method, path, init.credentials, body])
    if (path === uploads) return Response.json({ status: 'ok', upload: ticket })
    if (init.method === 'PUT') return new Response(null)
    return Response.json(mutationFixture())
  }
  const run = jm.references.createReferenceUploadAction({
    ...input,
    onProgress: (done, total) => progress.push([done, total]),
  })
  const [result] = await Promise.all([run(), run()])
  assert.equal(result.state.taskVersion, 12)
  assert.equal(result.reference.role, 'product')
  assert.deepEqual(progress, [
    [1, 2],
    [2, 2],
  ])
  assert.deepEqual(requests, [
    ['POST', uploads, 'same-origin', { fileName: 'product.png', contentType: 'image/png', byteSize: 3 }],
    ['PUT', url + '?partNumber=1', 'omit', 'ab'],
    ['PUT', url + '?partNumber=2', 'omit', 'c'],
    [
      'POST',
      uploads + '/up_1/complete',
      'same-origin',
      {
        expectedVersion: 11,
        crop: input.crop,
        trim: null,
        sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      },
    ],
  ])
})

test('JM-008 分片失败不绑定，显式重试只补失败分片，成功后不重复写入', async () => {
  const paths: unknown[] = []
  let failed = false
  globalThis.fetch = async (path, init) => {
    paths.push(path)
    if (path === uploads) return Response.json({ status: 'ok', upload: ticket })
    if (path === url + '?partNumber=2' && !failed) {
      failed = true
      return new Response(null, { status: 503 })
    }
    if (init?.method === 'PUT') return new Response(null)
    return Response.json(mutationFixture())
  }
  const run = jm.references.createReferenceUploadAction(input)
  await assert.rejects(run(), { code: 'UPLOAD_PART_FAILED', retryable: true })
  assert.deepEqual(paths, [uploads, url + '?partNumber=1', url + '?partNumber=2'])
  await run()
  await run()
  assert.deepEqual(paths.slice(3), [url + '?partNumber=2', uploads + '/up_1/complete'])
})

test('JM-008 错误角色、大小、分片数或凭证在传输前拒绝', async () => {
  for (const change of [{ role: 'person' }, { byteSize: 4 }, { partCount: 1 }, { uploadGrant: null }]) {
    const paths: unknown[] = []
    globalThis.fetch = async (path) => {
      paths.push(path)
      return Response.json({ status: 'ok', upload: { ...ticket, ...change } })
    }
    await assert.rejects(jm.references.createReferenceUploadAction(input)())
    assert.deepEqual(paths, [uploads])
  }
})

test('JM-008 分片间取消阻止后续传输和绑定', async () => {
  const controller = new AbortController()
  const paths: unknown[] = []
  globalThis.fetch = async (path) => {
    paths.push(path)
    return Response.json({ status: 'ok', upload: ticket })
  }
  const run = jm.references.createReferenceUploadAction({
    ...input,
    signal: controller.signal,
    onProgress: () => controller.abort(),
  })
  await assert.rejects(run(), { name: 'AbortError' })
  assert.deepEqual(paths, [uploads, url + '?partNumber=1'])
})

test('JM-008 摘要计算期间切换任务，旧操作不确认', async () => {
  let active = true
  const paths: unknown[] = []
  globalThis.fetch = async (path) => {
    paths.push(path)
    return Response.json({ status: 'ok', upload: ticket })
  }
  const run = jm.references.createReferenceUploadAction({
    ...input,
    isActive: () => active,
    onProgress(done, total) {
      if (done === total) {
        queueMicrotask(() => {
          active = false
        })
      }
    },
  })
  await assert.rejects(run(), /任务已切换/u)
  assert.deepEqual(paths, [uploads, url + '?partNumber=1', url + '?partNumber=2'])
})

test('JM-008 项目会话结束后旧操作不能借用新授权', async () => {
  const session = jm.narration.openNarrationSession('w', 'p', 'synthetic', () => {})
  const run = jm.references.createReferenceUploadAction(input)
  session.release()
  let requests = 0
  globalThis.fetch = async () => {
    requests++
    return new Response(null, { status: 403 })
  }
  await assert.rejects(run(), /当前项目会话已结束/u)
  assert.equal(requests, 0)
})

test('JM-008 确认被拒保留原错误，重复执行不再写入或另行绑定', async () => {
  const writes: unknown[] = []
  globalThis.fetch = async (path, init) => {
    if (init?.method === 'PUT') return new Response(null)
    writes.push(path)
    if (path === uploads) return Response.json({ status: 'ok', upload: ticket })
    return Response.json({ code: 'DIGEST_MISMATCH', message: '摘要不匹配' }, { status: 409 })
  }
  const run = jm.references.createReferenceUploadAction(input)
  await assert.rejects(run(), { status: 409, code: 'DIGEST_MISMATCH' })
  await assert.rejects(run(), { status: 409 })
  assert.deepEqual(writes, [uploads, uploads + '/up_1/complete'])
})
