import { uploadProjectImage } from '../lib/edit-revision-client.ts'
import { uploadImageReference } from '../lib/image-creation-upload.ts'
import { uploadAssetMedia } from '../lib/remake-upload.ts'
import { uploadCyFile } from '../lib/script-pairing-upload.ts'
import { uploadBenchmarkFile } from '../lib/jm-transcription-client.ts'
import { uploadSegmentClip } from '../lib/jm-review-client.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { uploadParts } from '../lib/narration-upload.ts'

const contentType = 'video/mp4'
const expiresAt = new Date(Date.now() + 300_000).toISOString()
const grant = {
  url: 'https://platform.test/v1/cos/grants/g?sig=synthetic&transport=cos-direct-v1',
  method: 'PUT',
  expiresAt,
}
const ticket = { uploadGrant: grant, contentType, partCount: 1, partSizeBytes: 3 }
const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const receipt = { partNumber: 1, byteSize: 3, sha256: digest }
const headers = { 'content-type': contentType, 'x-cos-forbid-overwrite': 'true' }
const time = Math.floor(Date.now() / 1000)
const query = new URLSearchParams({
  'q-sign-algorithm': 'sha1',
  'q-ak': 'synthetic',
  'q-sign-time': `${time};${time + 60}`,
  'q-key-time': `${time};${time + 60}`,
  'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
  'q-url-param-list': 'x-cos-security-token',
  'q-signature': 'a'.repeat(40),
  'x-cos-security-token': 'synthetic',
})
const direct = {
  url: `https://example-1234567890.cos.ap-beijing.myqcloud.com/tmp/part?${query}`,
  headers,
  method: 'PUT',
  expiresAt: new Date((time + 60) * 1000).toISOString(),
}
test('JM 仅向已准备的 COS 地址写入原字节，冲突只核验摘要', async (t) => {
  const requests: Request[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init))
    if (url.endsWith('action=prepare')) return Response.json({ direct })
    if (url.endsWith('action=confirm')) return Response.json(receipt)
    return new Response(null, { status: 409 })
  })
  await uploadParts(new TextEncoder().encode('abc'), ticket)
  assert.deepEqual(
    requests.map((r) => r.method),
    ['POST', 'PUT', 'POST'],
  )
  const metadata = { sha256: digest, byteSize: 3, contentType }
  for (const [index, action] of [
    [0, 'prepare'],
    [2, 'confirm'],
  ] as const) {
    const request = requests[index]!
    assert.ok(request.url === grant.url + '&partNumber=1&action=' + action)
    assert.equal(request.headers.get('content-type'), 'application/json')
    assert.deepEqual(await request.json(), metadata)
  }
  const put = requests[1]!
  assert.ok(put.url === direct.url)
  assert.equal(await put.text(), 'abc')
  assert.deepEqual(Object.fromEntries(put.headers), headers)
  assert.equal(put.credentials, 'omit')
  assert.equal(put.redirect, 'error')
  assert.equal(put.referrerPolicy, 'no-referrer')
  assert.equal(put.cache, 'no-store')
})

test('未识别的传输、过期授权及不可验证的签名地址不发送分片', async (t) => {
  let target = direct
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return Response.json({ direct: target })
  })
  const rejected = async (uploadGrant = grant) =>
    assert.rejects(uploadParts(new Blob(['abc']), { ...ticket, uploadGrant }), {
      code: 'UPLOAD_GRANT_INVALID',
      retryable: false,
    })
  await rejected({ ...grant, url: grant.url + '&transport=unknown' })
  await rejected({ ...grant, url: grant.url.replace('cos-direct-v1', 'unknown') })
  await rejected({ ...grant, expiresAt: new Date(0).toISOString() })
  await rejected({ ...grant, url: grant.url.replace('sig=', 'missing=') })
  assert.equal(calls, 0)
  for (const change of [
    { url: direct.url.replace('.com/', '.com.evil.test/') },
    { url: direct.url.replace('https:', 'http:') },
    { url: direct.url.replace('https://', 'https://user@') },
    { url: direct.url.replace('q-signature', 'missing') },
    { url: direct.url + '&q-signature=other' },
    { url: direct.url.replace('q-key-time=', 'q-key-time=invalid') },
    { url: direct.url.replace('&x-cos-security-token=', '&missing=') },
    { url: direct.url.replace('content-length', 'missing') },
    { url: direct.url.split('?')[0]! },
    { url: 'http://127.0.0.1:9000/part' },
    { headers: { ...headers, authorization: 'private' } },
    { headers: { ...headers, 'content-type': 'image/png' } },
    { method: 'POST' },
    { expiresAt: new Date(0).toISOString() },
  ]) {
    calls = 0
    target = { ...direct, ...change }
    await rejected()
    assert.equal(calls, 1)
  }
})

test('撤权、网络失败、确认不一致均不回退或泄露', async (t) => {
  let calls = 0
  let failAt = 1
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    if (calls === failAt)
      return Response.json(
        { code: 'GRANT_REVOKED', message: 'private ' + direct.url, retryable: false },
        { status: 403 },
      )
    if (failAt === 0) throw new Error('private ' + grant.url)
    if (calls === 1) return Response.json({ direct })
    return Response.json({ ...receipt, sha256: 'wrong' })
  })
  for (failAt of [0, 1, 2, 3, 4]) {
    calls = 0
    await assert.rejects(uploadParts(new Blob(['abc']), ticket), (error: Error) => {
      assert.doesNotMatch(String(error) + JSON.stringify(error), /private|sig=|https:|synthetic/u)
      assert.match(error.message, /中断|权限|核验/u)
      return true
    })
    assert.equal(calls, Math.max(1, Math.min(failAt, 3)))
  }
})

const file = new File(['abc'], 'clip.mp4', { type: contentType })
const upload = {
  ...ticket,
  uploadId: 'upl_1',
  fileName: file.name,
  byteSize: file.size,
  status: 'pending',
  expiresAt,
  uploadedParts: [],
}
const picture = new File(['abc'], 'test.png', { type: 'image/png' })
const entries = [
  () =>
    uploadProjectImage('ws', 'p', {
      bytes: picture,
      fileName: picture.name,
      contentType: picture.type,
      name: 'test',
    }),
  () => uploadImageReference('ws', 'p', picture),
  () => uploadAssetMedia('ws', 'p', file, 'video'),
  () => uploadCyFile('/assets', file, 'video'),
  () => uploadBenchmarkFile('ws', 'p', 'task', file),
  () => uploadSegmentClip({ workspaceId: 'ws', projectId: 'p', taskId: 'task', file, index: 1 }),
]
test('IC CY JM 各入口收到直传拒绝后停止，禁止续签、重发、登记或回显', async (t) => {
  const methods: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    methods.push(init.method ?? 'GET')
    if (methods.length === 1) return Response.json({ status: 'ok', upload })
    return Response.json(
      { code: 'GRANT_REVOKED', message: 'private ' + url, retryable: false },
      { status: 403 },
    )
  })
  for (const entry of entries) {
    methods.length = 0
    const error = await entry().then(
      (result) => ('error' in result ? result.error : undefined),
      (reason: unknown) => reason,
    )
    assert.deepEqual(methods, ['POST', 'POST'])
    assert.ok(error && typeof error === 'object' && 'message' in error)
    assert.match(String(error.message), /权限/u)
    assert.doesNotMatch(String(error.message) + JSON.stringify(error), /private|synthetic|https:/u)
  }
})

test('FrameStudio 回环仅透传直传授权，禁止代理转发直传或未知模式', async () => {
  const { POST } = await import('../app/api/cy/frame-jobs/[...path]/route.ts')
  const { jsonRequest, withUpstream } = await import('./support/route-upstream.mts')
  const { FRAME_JOBS_BASE_PATH: base, sameOriginHeaders } =
    await import('./support/frame-jobs-route-shared.mts')
  const path = base + '/assets/uploads'
  const post = (url: string) =>
    POST(jsonRequest(url, { method: 'POST', headers: sameOriginHeaders(), body: '{}' }))
  let body = JSON.stringify({ status: 'ok', upload })
  await withUpstream(
    () => ({ status: 200, body }),
    async () => {
      for (const url of [path, path + '/upl_1/grant']) {
        const response = await post(url)
        assert.equal(response.status, 200)
        assert.ok((await response.text()).includes('transport=cos-direct-v1'))
      }
      body = JSON.stringify({
        status: 'ok',
        upload: {
          ...upload,
          uploadGrant: {
            ...grant,
            url: 'http://127.0.0.1:1/v1/cos/grants/g?sig=synthetic&transport=cos-direct-v1',
          },
        },
      })
      assert.equal((await post(path + '/upl_1/parts/1')).status, 502)
      body = body.replace('cos-direct-v1', 'invalid')
      assert.equal((await post(path)).status, 502)
    },
  )
})

test('Chromium 三台原生直传及 FrameStudio 中断续传', { timeout: 25000 }, async () => {
  const { browserFlow } = await import('./support/eng-cos-browser.mts')
  await browserFlow(upload, direct, receipt)
})

test('Chromium 双回环端口隔离与生产禁用，核对 Content-Length 和同源 Cookie', { timeout: 25000 }, async () => {
  const { loopbackFlow } = await import('./support/eng-cos-browser.mts')
  await loopbackFlow(upload, direct, receipt)
})

test('MP-002 保留已知失败代码与重试语义，舍弃敏感正文', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ code: 'GRANT_EXPIRED', message: grant.url, retryable: false }, { status: 403 }),
  )
  await assert.rejects(uploadParts(file, ticket), {
    code: 'GRANT_EXPIRED',
    message: '上传授权已过期，请重新申请',
    retryable: false,
  })
})

test('旧 JM 授权仍可续签一次，换会话时禁止写入', async (t) => {
  const methods: string[] = []
  const legacy = { ...upload, uploadGrant: { ...grant, url: grant.url.split('&')[0] } }
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    methods.push(init.method ?? 'GET')
    if (methods.length === 1) return Response.json({ status: 'ok', upload: legacy })
    if (methods.length === 2) return new Response(null, { status: 403 })
    return Response.json({ status: 'ok', upload: { ...legacy, uploadId: 'other' } })
  })
  await assert.rejects(uploadBenchmarkFile('ws', 'p', 'task', file), { code: 'UPLOAD_GRANT_INVALID' })
  assert.deepEqual(methods, ['POST', 'PUT', 'POST'])
})

test('准备期间原授权到期，即使签名地址仍有效也不发送字节', async (t) => {
  let now = Date.now()
  const uploadGrant = { ...grant, expiresAt: new Date(now + 1000).toISOString() }
  t.mock.method(Date, 'now', () => now)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    now += 2000
    return Response.json({ direct })
  })
  await assert.rejects(uploadParts(file, { ...ticket, uploadGrant }), { code: 'UPLOAD_GRANT_INVALID' })
  assert.equal(calls, 1)
})

test('签名与密钥时间窗一致且有效，直传期限不能超过 60 秒或父授权', async (t) => {
  let target = direct
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return Response.json({ direct: target })
  })
  const reject = async (parent = grant) => {
    calls = 0
    await assert.rejects(uploadParts(file, { ...ticket, uploadGrant: parent }), {
      code: 'UPLOAD_GRANT_INVALID',
    })
    assert.equal(calls, 1)
  }
  await reject({ ...grant, expiresAt: new Date((time + 30) * 1000).toISOString() })
  target = { ...direct, expiresAt: new Date((time + 120) * 1000).toISOString() }
  await reject()
  for (const [sign, key] of [
    [-1, 0],
    [0, -1],
    [-1, -1],
    [0, 1],
  ] as const) {
    const url = new URL(direct.url)
    url.searchParams.set('q-sign-time', `${time + sign};${time + 60}`)
    url.searchParams.set('q-key-time', `${time + key};${time + 60}`)
    target = { ...direct, url: url.href }
    await reject()
  }
  target = { ...direct, expiresAt: new Date((time + 20) * 1000).toISOString() }
  await reject()
})

test('准备、写入或确认超时都中断上传，不重发、不回显敏感地址', { timeout: 3000 }, async (t) => {
  const requests: string[] = []
  let pending = ''
  t.mock.method(AbortSignal, 'timeout', (ms: number) =>
    AbortSignal.abort(new DOMException(grant.url + ' ' + ms, 'TimeoutError')),
  )
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const phase = new URL(url).searchParams.get('action') ?? 'put'
    requests.push(phase)
    if (phase === pending) init.signal?.throwIfAborted()
    return Response.json(phase === 'prepare' ? { direct } : receipt)
  })
  const phases = ['prepare', 'put', 'confirm']
  for (pending of phases) {
    await assert.rejects(uploadParts(file, ticket), {
      code: 'UPLOAD_INTERRUPTED',
      status: 0,
      retryable: true,
      message: '分片上传中断，请检查网络',
    })
    assert.deepEqual(requests.splice(0), phases.slice(0, phases.indexOf(pending) + 1))
  }
})

test('拒绝双时间窗同时失效、尚未生效、倒置、空窗和非整数，禁止写桶', async (t) => {
  t.mock.method(Date, 'now', () => time * 1000)
  const target = new URL(direct.url)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return Response.json({ direct: { ...direct, url: target.href } })
  })
  for (const range of [
    `${time - 60};${time}`,
    `${time + 1};${time + 60}`,
    `${time + 61};${time + 60}`,
    `${time + 60};${time + 60}`,
    `${time}.0;${time + 60}`,
    `${time};${time + 60};`,
    '',
    'bad',
  ]) {
    target.searchParams.set('q-sign-time', range)
    target.searchParams.set('q-key-time', range)
    calls = 0
    await assert.rejects(uploadParts(file, ticket), { code: 'UPLOAD_GRANT_INVALID', retryable: false })
    assert.equal(calls, 1)
  }
})
