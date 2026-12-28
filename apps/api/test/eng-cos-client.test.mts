import assert from 'node:assert/strict'
import { createPrivateKey } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import type { WorkbenchRole } from '../src/access-policy.ts'
import type { JmOperationDeps, JmProjectContext } from '../src/jm/ops-shared.ts'
import { identityConfig, privatePem } from './support/identity-http-fixtures.mts'
import { uploadMediaVersion, putUploadPart } from '../src/imports-upload.ts'

const compiled = (name: string) => new URL('../dist/' + name + '.js', import.meta.url).href
const { PlatformAssetsClient } = (await import(
  compiled('platform-assets.client')
)) as typeof import('../src/platform-assets.client.ts')
const { AssetService } = (await import(compiled('asset.service'))) as typeof import('../src/asset.service.ts')
const { createFirstSegmentUpload } = (await import(
  compiled('jm/tail-frame-upload.ops')
)) as typeof import('../src/jm/tail-frame-upload.ops.ts')
const { createReferenceUpload } = (await import(
  compiled('jm/reference.ops')
)) as typeof import('../src/jm/reference.ops.ts')
const { createBenchmarkUpload, renewBenchmarkUpload } = (await import(
  compiled('jm/transcription-upload.ops')
)) as typeof import('../src/jm/transcription-upload.ops.ts')
const { createSegmentUpload, renewSegmentUpload } = (await import(
  compiled('jm/segment-upload.ops')
)) as typeof import('../src/jm/segment-upload.ops.ts')

const input = { fileName: 'clip.mp4', contentType: 'video/mp4', byteSize: 3 }
const caller = { ownerNamespace: identityConfig.ownerNamespace, actorId: 'user_demo' }
const config = {
  ...identityConfig,
  privateKey: createPrivateKey(privatePem),
  environment: 'test',
  ttlSeconds: 30,
}
const platform = new PlatformAssetsClient({ baseUrl: 'http://127.0.0.1:4000', timeoutMs: 3000 }, config)
const path = '/v1/storage/uploads'
const grantPath = path + '/upl_demo/grant'

function capture(t: TestContext) {
  const calls: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    calls.push([
      init.method,
      new URL(url).pathname,
      headers.get('x-upload-client'),
      headers.has('authorization'),
    ])
    return Response.json(
      { code: 'RESOURCE_ACCESS_DENIED', message: 'sensitive', retryable: false },
      { status: 403 },
    )
  })
  return calls
}

function assets(role: WorkbenchRole, opening = 'opening_demo') {
  const deps = [
    {
      requireWorkbenchSession: async () => ({ user: { id: caller.actorId } }),
      serviceJwtConfig: () => config,
    },
    {
      store: async () => ({
        membershipFor: async () => ({ grants: { [opening]: role } }),
        workspaceById: async () => ({ id: 'workspace_demo' }),
        entitlementFor: async (_: string, workbench: string) => ({
          id: 'opening_demo',
          workbench,
          ownerNamespace: caller.ownerNamespace,
        }),
        projectFor: async () => ({ id: 'project_demo' }),
      }),
    },
    { store: async () => ({ uploadIntentFor: async () => ({ id: 'upl_demo' }) }) },
  ] as unknown as ConstructorParameters<typeof AssetService>
  return new AssetService(...deps)
}

test('项目素材创建与续签标记浏览器，拒绝后不重试，读操作和旧 SDK 无标记', async (t) => {
  const calls = capture(t)
  const api = assets('admin')
  for (const workbench of ['ic', 'cy', 'jm']) {
    const route = {
      workspaceId: 'workspace_demo',
      projectId: 'project_demo',
      workbench,
      cookieHeader: undefined,
    }
    await assert.rejects(api.createUpload(route, input), { code: 'ASSET_VERSION_UNAVAILABLE' })
    await assert.rejects(api.renewUploadGrant(route, 'upl_demo'), { code: 'ASSET_VERSION_UNAVAILABLE' })
    await assert.rejects(api.getUpload(route, 'upl_demo'), { code: 'ASSET_VERSION_UNAVAILABLE' })
    assert.deepEqual(calls.splice(0), [
      ['POST', path, 'browser', true],
      ['POST', grantPath, 'browser', true],
      ['GET', path + '/upl_demo', null, true],
    ])
    await assert.rejects(assets('viewer').renewUploadGrant(route, 'upl_demo'), { code: 'ROLE_FORBIDDEN' })
    await assert.rejects(assets('admin', 'old_opening').renewUploadGrant(route, 'upl_demo'), {
      code: 'WORKBENCH_FORBIDDEN',
    })
    assert.equal(calls.length, 0)
  }
  await assert.rejects(platform.createUpload(caller, input), { code: 'ASSET_VERSION_UNAVAILABLE' })
  await assert.rejects(platform.renewUploadGrant(caller, 'upl_demo'), { code: 'ASSET_VERSION_UNAVAILABLE' })
  assert.deepEqual(calls, [
    ['POST', path, null, true],
    ['POST', grantPath, null, true],
  ])
})

test('JM 首段、参考、对标、片段的网页授权均标记 browser', async (t) => {
  const calls = capture(t)
  const context: JmProjectContext = {
    userId: caller.actorId,
    scope: {
      ownerNamespace: caller.ownerNamespace,
      workspaceId: 'workspace_demo',
      projectId: 'project_demo',
      workbench: 'jm',
    },
  }
  const pending = async () => ({ id: 'upl_demo', status: 'pending', segmentIndex: 0 })
  const deps = {
    platform,
    store: {
      taskById: async () => ({ spent: 0, segments: [{ status: 'draft' }] }),
      transcriptionForTask: async () => null,
      benchmarkUploadById: pending,
      segmentUploadById: pending,
    },
  } as unknown as JmOperationDeps
  const task = 'task_demo'
  for (const run of [
    () => createFirstSegmentUpload(deps, context, task, input),
    () => createReferenceUpload(deps, context, task, 'person', input),
    () => createBenchmarkUpload(deps, context, task, input),
    () => createSegmentUpload(deps, context, task, 0, input),
  ])
    await assert.rejects(run(), { code: 'ASSET_VERSION_UNAVAILABLE' })
  await assert.rejects(renewBenchmarkUpload(deps, context, task, 'upl_demo'), {
    code: 'ASSET_VERSION_UNAVAILABLE',
  })
  await assert.rejects(renewSegmentUpload(deps, context, task, 0, 'upl_demo'), {
    code: 'ASSET_VERSION_UNAVAILABLE',
  })
  assert.deepEqual(calls, [
    ...Array<unknown>(4).fill(['POST', path, 'browser', true]),
    ...Array<unknown>(2).fill(['POST', grantPath, 'browser', true]),
  ])
})

const media = {
  name: input.fileName,
  mimeType: input.contentType,
  bytes: 3,
  data: Buffer.from('abc'),
  sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}

test('后台导入与成片留存使用无标记旧授权 PUT 原字节，可完整登记', async (t) => {
  const { startAssetsPlatformStub } = await import('./support/assets-platform-stub.mts')
  const { publicKey } = await import('./support/identity-http-fixtures.mts')
  const stub = await startAssetsPlatformStub({ ...identityConfig, environment: 'test', publicKey })
  t.after(() => stub.close())
  const client = new PlatformAssetsClient({ baseUrl: stub.url, timeoutMs: 3000 }, config)
  const requests: string[] = []
  const send = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const target = new URL(url)
    if (target.origin !== stub.url) throw new Error('未授权外联')
    const h = new Headers(init.headers)
    requests.push([init.method, h.get('x-upload-client'), target.searchParams.get('transport')].join('|'))
    return send(url, init)
  })
  for (const retentionClass of ['original', 'result'] as const) {
    const uploaded = await uploadMediaVersion(client, caller, media, putUploadPart, { retentionClass })
    assert.equal(stub.version(uploaded.platformVersionId)?.sha256, media.sha256)
    assert.deepEqual(requests.splice(0), ['POST||', 'PUT||', 'POST||'])
  }
})

test('后台收到误签的直传或未知授权时拒绝 PUT，禁止删改标记降级', async (t) => {
  let transport = 'cos-direct-v1'
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    calls.push(init.method ?? 'GET')
    return Response.json({
      upload: {
        ...input,
        uploadId: 'upl_demo',
        status: 'pending',
        retentionClass: 'original',
        partCount: 1,
        partSizeBytes: 3,
        uploadedParts: [],
        expiresAt: '2099-01-01T00:00:00Z',
        graceUntil: '2099-01-01T00:00:00Z',
        uploadGrant: {
          method: 'PUT',
          expiresAt: '2099-01-01T00:00:00Z',
          url: 'https://mock.test/v1/cos/grants/g?sig=synthetic&transport=' + transport,
        },
      },
    })
  })
  for (transport of ['cos-direct-v1', 'unknown']) {
    await assert.rejects(uploadMediaVersion(platform, caller, media, putUploadPart), {
      code: 'PLATFORM_RESPONSE_INVALID',
    })
    assert.deepEqual(calls.splice(0), ['POST'])
  }
})

test('网页续签保留中台授权原文，拒绝其他会话的同名票据', async (t) => {
  const api = assets('admin')
  const route = {
    workspaceId: 'workspace_demo',
    projectId: 'project_demo',
    workbench: 'cy',
    cookieHeader: undefined,
  }
  const expiresAt = '2099-01-01T00:00:00Z'
  const uploadGrant = {
    url: 'https://platform.test/v1/cos/grants/g?sig=synthetic&transport=cos-direct-v1',
    method: 'PUT',
    expiresAt,
  }
  let uploadId = 'upl_demo'
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (new Headers(init.headers).get('x-upload-client') !== 'browser')
      return new Response(null, { status: 400 })
    return Response.json({
      upload: {
        ...input,
        uploadId,
        status: 'pending',
        retentionClass: 'original',
        partCount: 1,
        partSizeBytes: 3,
        uploadedParts: [],
        expiresAt,
        graceUntil: expiresAt,
        uploadGrant,
      },
    })
  })
  const response = await api.renewUploadGrant(route, uploadId)
  assert.equal(response.status, 200)
  const { upload } = response.body as { upload: { uploadGrant: { url: string } } }
  assert.ok(upload.uploadGrant.url === uploadGrant.url)
  uploadId = 'upl_other'
  await assert.rejects(api.renewUploadGrant(route, 'upl_demo'), { code: 'PLATFORM_RESPONSE_INVALID' })
})
