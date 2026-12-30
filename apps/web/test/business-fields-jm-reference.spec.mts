import { expect, test } from '@playwright/test'
import { references } from '../lib/business-api/jm.ts'
import { mutationFixture } from './support/jm-008-reference-model-fixtures.mts'

const original = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = original
})

const uploads =
  '/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks/jmt_1/references/product/uploads'
const grant = 'https://platform.test/v1/cos/grants/g?sig=test&transport=cos-direct-v1'
const sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const contentType = 'image/png'
const part = grant + '&partNumber=1&action='

function signedPart() {
  const now = Math.floor(Date.now() / 1000)
  const interval = [now, now + 50].join(';')
  const query = new URLSearchParams({
    'q-sign-algorithm': 'sha1',
    'q-ak': 'synthetic',
    'q-sign-time': interval,
    'q-key-time': interval,
    'q-header-list': 'content-length;content-type;host;x-cos-forbid-overwrite',
    'q-signature': 'a'.repeat(40),
    'x-cos-security-token': 'synthetic',
  })
  return {
    url: 'https://synthetic-1234567890.cos.ap-beijing.myqcloud.com/part?' + query.toString(),
    headers: { 'content-type': contentType, 'x-cos-forbid-overwrite': 'true' },
    method: 'PUT',
    expiresAt: new Date((now + 50) * 1000).toISOString(),
  }
}

function referenceFetch(input: {
  calls: unknown[]
  direct: ReturnType<typeof signedPart>
  expiresAt: string
  metadata: { fileName: string; byteSize: number; contentType: string }
  receipt: { partNumber: number; byteSize: number; sha256: string }
}) {
  return async (...args: Parameters<typeof fetch>) => {
    const [path, init = {}] = args
    const body: unknown =
      typeof init.body === 'string' ? JSON.parse(init.body) : await new Response(init.body).text()
    input.calls.push([init.method, path, init.credentials, body])
    if (path === uploads)
      return Response.json({
        status: 'ok',
        upload: {
          ...input.metadata,
          role: 'product',
          uploadId: 'up_1',
          status: 'pending',
          partSizeBytes: 3,
          partCount: 1,
          uploadedParts: [],
          expiresAt: input.expiresAt,
          graceUntil: input.expiresAt,
          uploadGrant: { url: grant, method: 'PUT', expiresAt: input.expiresAt },
        },
      })
    if (path === part + 'prepare') return Response.json({ direct: input.direct })
    if (path === input.direct.url) return new Response(null)
    if (path === part + 'confirm') return Response.json(input.receipt)
    if (path === uploads + '/up_1/complete') return Response.json(mutationFixture())
    throw new Error('未预期请求')
  }
}

for (const mismatch of [false, true]) {
  test('JM-008 参考直传' + (mismatch ? '摘要冲突不绑定' : '并发只确认一次并携带裁切与版本'), async () => {
    const direct = signedPart()
    const calls: unknown[] = []
    const expiresAt = new Date(Date.now() + 300_000).toISOString()
    const file = new File(['abc'], 'product.png', { type: contentType })
    const metadata = { fileName: file.name, byteSize: 3, contentType }
    const receipt = { partNumber: 1, byteSize: 3, sha256: mismatch ? '0'.repeat(64) : sha256 }
    globalThis.fetch = referenceFetch({ calls, direct, expiresAt, metadata, receipt })
    const crop = { x: 0, y: 1, width: 8, height: 6 }
    const run = references.createReferenceUploadAction({
      workspaceId: 'w',
      projectId: 'p',
      taskId: 'jmt_1',
      expectedVersion: 11,
      role: 'product',
      file,
      crop,
      trim: null,
    })
    const upload = Promise.all([run(), run()])
    const digest = { byteSize: 3, sha256, contentType }
    const expected: unknown[] = [
      ['POST', uploads, 'same-origin', metadata],
      ['POST', part + 'prepare', 'omit', digest],
      ['PUT', direct.url, 'omit', 'abc'],
      ['POST', part + 'confirm', 'omit', digest],
    ]
    if (mismatch) {
      await expect(upload).rejects.toMatchObject({ code: 'UPLOAD_PART_MISMATCH' })
    } else {
      const [result] = await upload
      expect(result.state.taskVersion).toBe(12)
      expect(result.reference.role).toBe('product')
      expected.push([
        'POST',
        uploads + '/up_1/complete',
        'same-origin',
        { expectedVersion: 11, sha256, crop, trim: null },
      ])
    }
    expect(calls).toEqual(expected)
  })
}
