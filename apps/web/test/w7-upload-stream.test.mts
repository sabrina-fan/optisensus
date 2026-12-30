import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import * as upload from '../lib/upload-part.ts'
import { UploadPartError } from '../lib/upload-grant.ts'
import { partBoundsOf, sha256HexOf, sha256OfBlob, totalPartCount } from '../lib/upload-stream.ts'

test('SH-002 代理分片拒绝无效输入，合法分片只发送一次且不携带会话', async (t) => {
  const grant = { url: 'https://upload.invalid/parts?sig=fixture', method: 'PUT' }
  const calls: [string, RequestInit | undefined][] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push([url, init])
    return new Response(null, { status: 204 })
  })
  const bytes = new Uint8Array([1, 2])
  const type = 'image/png'
  for (const [number, mime, data] of [
    [0, type, bytes],
    [1.5, type, bytes],
    [1, '', bytes],
    [1, type, new Blob()],
  ] as const) {
    await assert.rejects(
      upload.sendUploadPart(grant, number, mime, data),
      (error) => error instanceof UploadPartError && error.code === 'UPLOAD_GRANT_INVALID',
    )
  }
  assert.equal(calls.length, 0)
  await upload.sendUploadPart(grant, 1, type, bytes)
  assert.equal(calls.length, 1)
  const [url, init] = calls[0] ?? []
  assert.equal(url, grant.url + '&partNumber=1')
  assert.equal(init?.method, 'PUT')
  assert.equal(init?.credentials, 'omit')
  assert.equal(init?.redirect, 'error')
  assert.ok(init?.body instanceof Blob)
  assert.deepEqual(new Uint8Array(await init.body.arrayBuffer()), bytes)
})

test('SH-002 直传遇到已存在的分片仍需核对回执，摘要不一致不能报成功', async (t) => {
  const now = Math.floor(Date.now() / 1000)
  const expiresAt = new Date((now + 30) * 1000).toISOString()
  const grant = {
    url: 'https://platform.invalid/v1/cos/grants/example?transport=cos-direct-v1&sig=fixture',
    method: 'PUT',
    expiresAt,
  }
  const type = 'image/png'
  const params = new URLSearchParams({
    'q-sign-time': now + ';' + (now + 30),
    'q-key-time': now + ';' + (now + 30),
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
    'q-ak': 'fixture',
    'x-cos-security-token': 'fixture',
    'q-sign-algorithm': 'sha1',
    'q-signature': '0'.repeat(40),
  })
  const direct = {
    url: 'https://fixture-123.cos.ap-test.myqcloud.com/part?' + params,
    method: 'PUT',
    headers: { 'content-type': type, 'x-cos-forbid-overwrite': 'true' },
    expiresAt,
  }
  const requests: string[] = []
  const bytes = new Uint8Array([3, 4])
  const digest = createHash('sha256').update(bytes).digest('hex')
  let sha256 = 'invalid'
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(init.method + ' ' + url)
    assert.equal(init.credentials, 'omit')
    if (url === direct.url) return new Response(null, { status: 409 })
    assert.ok(typeof init.body === 'string')
    assert.deepEqual(JSON.parse(init.body), { sha256: digest, byteSize: 2, contentType: type })
    if (url.endsWith('action=prepare')) return Response.json({ direct })
    return Response.json({ partNumber: 1, byteSize: 2, sha256 })
  })
  await assert.rejects(
    upload.sendUploadPart(grant, 1, type, bytes),
    (error) => error instanceof UploadPartError && error.code === 'UPLOAD_PART_MISMATCH',
  )
  sha256 = digest
  await upload.sendUploadPart(grant, 1, type, bytes)
  const expected = [
    'POST ' + grant.url + '&partNumber=1&action=prepare',
    'PUT ' + direct.url,
    'POST ' + grant.url + '&partNumber=1&action=confirm',
  ]
  assert.deepEqual(requests, [...expected, ...expected])
})

test('W7 前端增量 SHA-256 与分块摘要保持一致', async () => {
  const len = 200_001
  const bytes = new Uint8Array(len)
  for (let index = 0; index < len; index += 1) bytes[index] = (index * 31 + 7) & 0xff
  const expected = createHash('sha256').update(bytes).digest('hex')
  assert.equal(sha256HexOf(bytes), expected)
  assert.equal(await sha256OfBlob(new Blob([bytes]), 997), expected)
  assert.equal(await sha256OfBlob(new Blob([bytes]), 199_999), expected)
  assert.equal(await sha256OfBlob(new Blob([bytes]), 4097), expected)
  assert.equal(await sha256OfBlob(new Blob([])), createHash('sha256').digest('hex'))
  await assert.rejects(() => sha256OfBlob(new Blob([bytes]), 0), /SHA-256 分块大小非法/u)
})

test('W7 前端分片边界计算覆盖大文件与非法分片号', () => {
  assert.equal(totalPartCount(17 * 1024 * 1024, 5 * 1024 * 1024), 4)
  assert.deepEqual(partBoundsOf(17 * 1024 * 1024, 5 * 1024 * 1024, 4), {
    start: 15 * 1024 * 1024,
    end: 17 * 1024 * 1024,
  })
  assert.equal(totalPartCount(2 * 1024 * 1024 * 1024, 5 * 1024 * 1024), 410)
  assert.deepEqual(partBoundsOf(2 * 1024 * 1024 * 1024, 5 * 1024 * 1024, 410), {
    start: 409 * 5 * 1024 * 1024,
    end: 2 * 1024 * 1024 * 1024,
  })
  assert.equal(partBoundsOf(10, 4, 0), undefined)
  assert.equal(partBoundsOf(10, 4, 4), undefined)
})

test('ENG-COS 重选同一文件只恢复本人本项目的会话，旧回执不能清掉新会话', async () => {
  const { uploadRecovery } = await import('../lib/upload-recovery.ts')
  const scope = ['ic', 'user', 'workspace', 'project']
  const file = new File(['first'], 'a.png', { type: 'image/png' })
  const digest = await sha256OfBlob(file)
  const original = uploadRecovery(scope)
  original.save(file, digest, 'upl_a')
  const reopened = uploadRecovery(scope)
  assert.equal(reopened.find(file, digest), 'upl_a')
  assert.equal(reopened.find(file, await sha256OfBlob(new Blob(['other']))), undefined)
  assert.equal(reopened.find(new File([file], 'b.png', { type: file.type }), digest), undefined)
  for (const key of scope) {
    const other = uploadRecovery(scope.map((x) => (x === key ? 'another' : x)))
    assert.equal(other.find(file, digest), undefined)
  }
  reopened.save(file, digest, 'upl_b')
  original.clear('upl_a')
  assert.equal(reopened.find(file, digest), 'upl_b')
  reopened.clear('upl_b')
  assert.equal(reopened.find(file, digest), undefined)
})

test('ENG-COS 仅跳过与原文件分片边界及摘要相符的片，拒绝错片、重复片和缺字段', async () => {
  const { verifiedPartNumbers } = await import('../lib/upload-recovery.ts')
  const file = new File(['abcdefg'], 'a.mp4')
  const last = { partNumber: 3, byteSize: 1, sha256: createHash('sha256').update('g').digest('hex') }
  const first = { partNumber: 1, byteSize: 3, sha256: createHash('sha256').update('abc').digest('hex') }
  assert.deepEqual(await verifiedPartNumbers(file, 3, [last, first]), new Set([1, 3]))
  assert.deepEqual(await verifiedPartNumbers(file, 3, []), new Set())
  for (const invalid of [
    null,
    undefined,
    [first, first],
    [false],
    [{ ...first, partNumber: 2 }],
    [{ ...last, byteSize: 3 }],
    [{ ...last, partNumber: 4 }],
  ]) {
    await assert.rejects(verifiedPartNumbers(file, 3, invalid), { code: 'UPLOAD_PART_MISMATCH' })
  }
})
