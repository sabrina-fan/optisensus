import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { createLibrary, libraryBody, renewUpload, startUpload, uploadOf } from './support/jm-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'

const input = { role: 'person', fileName: 'sample.mp4', contentType: 'video/mp4', byteSize: 3 }
const uploads = '/v1/storage/uploads'
const expiresAt = '2099-01-01T00:00:00Z'

async function platformFixture(t: TestContext) {
  const calls: unknown[] = []
  const state = { direct: true, status: 200, calls }
  let sequence = 0
  const server = createServer((request, response) => {
    request.resume()
    const browser = request.headers['x-upload-client'] === 'browser'
    calls.push([request.method, request.url, browser, Boolean(request.headers.authorization)])
    response.setHeader('content-type', 'application/json')
    if (state.status !== 200) {
      const code = state.status === 409 ? 'UPLOAD_EXPIRED' : 'PLATFORM_UNAVAILABLE'
      response.writeHead(state.status).end(JSON.stringify({ code }))
      return
    }
    const uploadId = request.url === uploads ? 'upl_' + ++sequence : request.url?.split('/').at(-2)
    const transport = browser && state.direct ? '?transport=cos-direct-v1' : ''
    const url = 'https://platform.test/grants/' + calls.length + transport
    response.end(
      JSON.stringify({
        upload: {
          uploadId,
          fileName: '人物参考.mp4',
          byteSize: input.byteSize,
          contentType: input.contentType,
          status: 'pending',
          retentionClass: 'original',
          partSizeBytes: 3,
          partCount: 1,
          uploadedParts: [],
          expiresAt,
          graceUntil: expiresAt,
          uploadGrant: { method: 'PUT', url, expiresAt },
        },
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server[Symbol.asyncDispose]())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return { state, origin: 'http://127.0.0.1:' + address.port }
}

test('JM 素材库创建和续签请求网页授权，隔离其他库与工作空间，平台故障不降级重投', async (t) => {
  const { state, origin } = await platformFixture(t)
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'JM 素材库网页上传',
    extraEnv: { TC_PLATFORM_BASE_URL: origin },
  })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  const group = await createSyntheticGroup(ctx, 'library-upload', 'jm')
  const other = await createSyntheticGroup(ctx, 'other-upload', 'jm')
  const library = await createLibrary(ctx, group)
  const second = await createLibrary(ctx, group, libraryBody({ name: '其他素材' }))
  const start = () => startUpload(ctx, group, library.id, input)
  const forged = await startUpload(ctx, group, library.id, { ...input, url: 'https://untrusted.invalid' })
  assert.equal(forged.status, 400)
  assert.equal((await startUpload(ctx, other, library.id, input)).status, 404)
  assert.equal(state.calls.length, 0)

  const ticket = uploadOf(await start())
  assert.equal(ticket.uploadGrant?.url, 'https://platform.test/grants/1?transport=cos-direct-v1')
  const renew = () => renewUpload(ctx, group, library.id, ticket.uploadId)
  assert.equal((await renewUpload(ctx, other, library.id, ticket.uploadId)).status, 404)
  assert.equal((await renewUpload(ctx, group, second.id, ticket.uploadId)).status, 404)
  const renewed = uploadOf(await renew(), 200)
  assert.equal(renewed.uploadId, ticket.uploadId)
  assert.equal(renewed.uploadGrant?.url, 'https://platform.test/grants/2?transport=cos-direct-v1')
  const expected = [
    ['POST', uploads, true, true],
    ['POST', uploads + '/' + ticket.uploadId + '/grant', true, true],
  ]
  assert.deepEqual(state.calls.splice(0), expected)

  state.status = 503
  assert.equal((await start()).status, 503)
  assert.equal((await renew()).status, 503)
  assert.deepEqual(state.calls.splice(0), expected)

  state.status = 409
  const expired = await renew()
  assert.equal(expired.status, 409)
  assert.equal((expired.body as { code: string }).code, 'ASSET_UPLOAD_EXPIRED')
  assert.deepEqual(state.calls.splice(0), [expected[1]])

  state.status = 200
  state.direct = false
  const legacy = uploadOf(await start())
  assert.equal(legacy.uploadGrant?.url, 'https://platform.test/grants/1')
  const next = uploadOf(await renewUpload(ctx, group, library.id, legacy.uploadId), 200)
  assert.equal(next.uploadGrant?.url, 'https://platform.test/grants/2')
  assert.equal(next.uploadId, legacy.uploadId)
})
