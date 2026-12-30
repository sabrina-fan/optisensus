import { imageEdit, imageUpload } from '../lib/business-api/ic.ts'
import {
  expect,
  project,
  projectId,
  reply,
  type Serve,
  test,
  workspaceId,
} from './business-ic-media-http.mts'
import { capabilities, current, target } from './business-ic-media-image.mts'

const file = new File(['abc'], 'mask.png', { type: 'image/png' })
const sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const meta = { fileName: 'mask.png', byteSize: 3, contentType: 'image/png' }
const uploads = project + '/assets/uploads'
const grant = 'https://platform.invalid/v1/cos/grants/test?transport=cos-direct-v1&sig=test'
const part = { sha256, byteSize: 3, contentType: 'image/png' }
const reference = { assetId: 'marked', versionId: 'version-7', name: 'mask.png', contentType: 'image/png' }

function ticket(url: string) {
  return {
    ...meta,
    status: 'pending',
    uploadId: 'up1',
    partCount: 1,
    partSizeBytes: 10,
    uploadGrant: { method: 'PUT', url, expiresAt: new Date(Date.now() + 120000).toISOString() },
  }
}

function complete(serve: Serve) {
  serve({
    method: 'POST',
    url: uploads + '/up1/complete',
    body: { name: 'mask.png', sha256, category: 'image', purpose: 'reference' },
    response: reply({ asset: { id: 'marked', name: '标注' }, version: { ...part, versionId: 'version-7' } }),
  })
}

function mark(serve: Serve, version: string) {
  current(serve)
  capabilities(serve)
  const url = 'https://media.invalid/write'
  serve({ method: 'POST', url: uploads, body: meta, response: reply({ upload: ticket(url) }) })
  serve({ method: 'PUT', url: url + '?partNumber=1', body: 'abc', isolated: true, response: new Response() })
  complete(serve)
  current(serve, version)
  return imageEdit.prepareImageEdit(target, { prompt: '换成雪景', marked: file })
}

test('IC-007 标注图登记成功后以新资产版本替换原图引用', async ({ serve }) => {
  const result = await mark(serve, 'v#3')
  expect(result.references).toEqual([reference])
  expect(result.prompt).toContain('换成雪景')
  expect(result.configVersion).toBe(4)
})

test('IC-007 上传期间原图换版，阻止继续生成且不重复登记', async ({ serve }) => {
  await expect(mark(serve, 'v4')).rejects.toThrow(/版本已变更/u)
})

function signedPart() {
  const start = Math.floor(Date.now() / 1000)
  const range = start + ';' + (start + 50)
  const query = new URLSearchParams({
    'q-ak': 'test',
    'q-sign-time': range,
    'q-key-time': range,
    'q-sign-algorithm': 'sha1',
    'q-signature': 'a'.repeat(40),
    'x-cos-security-token': 'fake',
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
  })
  return {
    method: 'PUT',
    url: 'https://fake-123.cos.test.myqcloud.com/part?' + query,
    headers: { 'content-type': 'image/png', 'x-cos-forbid-overwrite': 'true' },
    expiresAt: new Date((start + 50) * 1000).toISOString(),
  }
}

async function interrupted(serve: Serve, taskId: string) {
  const manual = { actorId: 'tester', taskId, signal: new AbortController().signal }
  const upload = () => imageUpload.uploadImageReference(workspaceId, projectId, file, manual)
  const direct = signedPart()
  const post = { method: 'POST' as const, body: part, isolated: true }
  const url = grant + '&partNumber=1&action='
  serve({ method: 'POST', url: uploads, body: meta, response: reply({ upload: ticket(grant) }) })
  serve({ ...post, url: url + 'prepare', response: reply({ direct }) })
  serve({ method: 'PUT', url: direct.url, isolated: true, body: 'abc', response: new Response() })
  serve({
    ...post,
    url: url + 'confirm',
    response: Response.json({ code: 'COS_UNAVAILABLE' }, { status: 503 }),
  })
  expect(await upload()).toMatchObject({ ok: false, error: { code: 'COS_UNAVAILABLE' } })
  return upload
}

const renewal = { method: 'POST' as const, url: uploads + '/up1/grant' }

test('IC-007 续签原会话并核对已写入分片，只完成登记', async ({ serve }) => {
  const resume = await interrupted(serve, 'confirmed')
  const uploadedParts = [{ partNumber: 1, byteSize: 3, sha256 }]
  const upload = { ...ticket(grant + '2'), uploadedParts }
  serve({ ...renewal, response: reply({ upload }) })
  complete(serve)
  expect(await resume()).toMatchObject({ ok: true, value: { reference } })
})

test('IC-007 续签拒绝时不另开上传，分片摘要不符时不登记', async ({ serve }) => {
  const resume = await interrupted(serve, 'denied')
  const code = 'UPLOAD_GRANT_FORBIDDEN'
  serve({ ...renewal, response: Response.json({ code }, { status: 403 }) })
  expect(await resume()).toMatchObject({ ok: false, error: { code } })
  const uploadedParts = [{ partNumber: 1, byteSize: 3, sha256: 'b'.repeat(64) }]
  serve({ ...renewal, response: reply({ upload: { ...ticket(grant), uploadedParts } }) })
  expect(await resume()).toMatchObject({ ok: false, error: { code: 'UPLOAD_PART_MISMATCH' } })
})
