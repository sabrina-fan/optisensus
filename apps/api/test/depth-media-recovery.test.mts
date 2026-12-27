import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { DepthCompleteInput, DepthJobRecord, DepthPendingPatch } from '../src/depth-store-types.ts'
import {
  canvasDocumentOf,
  SOURCE_ASSET,
  SOURCE_VERSION,
  CANVAS_SOURCE_NODE,
} from './support/depth-http-fixture-data.mts'

const built = (file: string) => import(new URL('../dist/' + file, import.meta.url).href)
const { DepthService } = (await built('depth.service.js')) as typeof import('../src/depth.service.ts')
const { AccessError } = (await built('access-policy.js')) as typeof import('../src/access-policy.ts')
const { canonicalJson, sha256Hex } = (await built(
  'mp-003-contract.js',
)) as typeof import('../src/mp-003-contract.ts')
const route = { workspaceId: 'space', workbench: 'ic', projectId: 'project', cookieHeader: undefined }
const body = {
  trigger: 'canvas',
  assetId: SOURCE_ASSET,
  versionId: SOURCE_VERSION,
  canvasId: 'canvas',
  expectedVersion: 1,
  sourceNodeId: CANVAS_SOURCE_NODE,
  idempotencyKey: 'video-once',
  profileKey: 'video-profile',
  frameCount: 30,
  frameIntervalMs: 100,
  parameters: {
    videoDepth: { calibration: [0, 15].map((frame) => ({ frame, near: [20, 20], far: [5, 5] })) },
  },
}
function clip(codec: string) {
  const picture = 'color=black:size=480x270:rate=30:duration=1,drawbox=x=12:y=12:w=80:h=80:color=white:t=fill'
  const input = ['-v', 'error', '-f', 'lavfi', '-i', picture, '-threads', '1', '-c:v', codec]
  const options =
    codec === 'libx265' ? ['-x265-params', 'pools=none:frame-threads=1:log-level=error:bframes=0'] : []
  const format = codec === 'libvpx' ? ['-f', 'webm'] : ['-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4']
  return execFileSync('ffmpeg', [...input, ...options, ...format, 'pipe:1'], { timeout: 10000 })
}
const source = clip('libx264')
const depth = clip('libx265')
const webm = clip('libvpx')
function video(flags: { contentType: string }) {
  return flags.contentType === 'video/webm' ? webm : source
}
const origin = 'http://127.0.0.1'
function orderGateway(
  flags: { lost: boolean; missing: boolean; expiresAt: string | null; onSubmit: () => Promise<void> },
  counts: { submits: number; gets: number; lookups: number; cancels: number },
) {
  const profile = {
    purpose: 'vision.depth',
    profileKey: body.profileKey,
    provider: 'volcengine-mediakit',
    modelId: 'mk',
    configVersion: 2,
    available: true,
  }
  const receipt = {
    output: undefined as unknown,
    ...profile,
    inputDigest: '',
    parameters: {},
    invocationId: 'original',
    status: 'running',
  }
  const model = {
    listCapabilities: () => [
      { ...profile, authorization: { authorized: true, state: 'active', expiresAt: flags.expiresAt } },
    ],
    submitInvocation: async (_: unknown, input: { input: unknown; idempotencyKey: string }) => {
      counts.submits++
      assert.equal(input.idempotencyKey, body.idempotencyKey)
      receipt.inputDigest = sha256Hex(canonicalJson(input.input))
      await flags.onSubmit()
      if (flags.lost) throw new AccessError('MODEL_PROVIDER_UNAVAILABLE', 'lost', 503, 'lost')
      return { invocation: { ...receipt } }
    },
    lookupInvocation: (_: unknown, key: string) => {
      counts.lookups++
      assert.equal(key, body.idempotencyKey)
      if (flags.missing) throw new AccessError('MODEL_INVOCATION_NOT_FOUND', 'not found', 404, 'not_found')
      return { ...receipt }
    },
    getInvocation: (_: unknown, id: string) => {
      counts.gets++
      if (receipt.status === 'succeeded')
        throw new AccessError('MODEL_PROVIDER_UNAVAILABLE', 'lost', 503, 'lost')
      assert.equal(id, 'original')
      return { ...receipt }
    },
    cancelInvocation: () => {
      counts.cancels++
      return { ...receipt, status: 'cancelled' }
    },
  }
  return { model, receipt }
}

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T00:00:00Z') })
  const counts = { uploads: 0, reads: 0, submits: 0, lookups: 0, gets: 0, cancels: 0 }
  const flags = {
    delay: 0,
    lost: false,
    missing: false,
    expiresAt: null as string | null,
    contentType: 'video/mp4',
    revoked: false,
    sessionExpired: false,
    afterUpload: () => {},
    onCreate: () => {},
    onSubmit: async () => {},
  }
  const { model, receipt } = orderGateway(flags, counts)
  const platform = mediaPlatform(t, counts, flags)
  const store = repository(flags)
  const access = {
    authorizeProjectScope: () => {
      if (flags.sessionExpired) throw new AccessError('SESSION_EXPIRED', '会话失效', 401, 'expired')
      return {
        ...route,
        userId: 'actor',
        project: { id: route.projectId },
        ownerNamespace: 'tenant',
        canWrite: true,
      }
    },
  }
  const service = (Service = DepthService) =>
    new Service(
      access as never,
      { forAssets: () => platform, forModel: () => model } as never,
      { store: () => store } as never,
      {} as never,
      { store: () => store } as never,
    )
  const api = service()
  return {
    api,
    service,
    counts,
    flags,
    receipt,
    store,
    submit: () => api.submit(route, body),
    reconcile: () => api.reconcileJob(route, store.findJob().id),
  }
}

function mediaPlatform(
  t: TestContext,
  counts: { reads: number; uploads: number },
  flags: { delay: number; contentType: string; afterUpload: () => void },
) {
  const types = new Map<string, string>()
  const files = new Map<string, Uint8Array>([['/depth', new Uint8Array(depth)]])
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(new URL(url).origin, origin)
    if (options.method === 'PUT') {
      files.set(new URL(url).pathname, options.body as Uint8Array)
      return new Response(null)
    }
    counts.reads++
    return new Response(new Uint8Array(files.get(new URL(url).pathname) ?? video(flags)), {
      headers: { 'content-type': flags.contentType },
    })
  })
  return {
    issueReadGrant: (_: unknown, versionId: string) => ({
      versionId,
      purpose: 'transfer',
      method: 'GET',
      url: origin + '/' + versionId,
      expiresAt: new Date(Date.now() + 5000).toISOString(),
    }),
    createUpload: (_: unknown, info: { byteSize: number; contentType: string }) => {
      const uploadId = 'work-' + ++counts.uploads
      types.set(uploadId, info.contentType)
      return {
        ...info,
        uploadId,
        partCount: 1,
        partSizeBytes: info.byteSize,
        uploadGrant: { url: origin + '/' + uploadId },
      }
    },
    acquireHold: () => {},
    completeUpload: (_: unknown, versionId: string, info: object) => {
      t.mock.timers.tick(flags.delay)
      flags.afterUpload()
      return { version: { ...info, versionId, contentType: types.get(versionId), status: 'ready' } }
    },
  }
}

function repository(flags: { contentType: string; revoked: boolean; onCreate: () => void }) {
  let saved: DepthJobRecord
  const canvas = canvasDocumentOf()
  const link = () => ({
    assetId: SOURCE_ASSET,
    platformVersionId: SOURCE_VERSION,
    contentType: flags.contentType,
    byteSize: video(flags).length,
    sha256: createHash('sha256').update(video(flags)).digest('hex'),
  })
  return {
    findCanvas: () => ({
      id: 'canvas',
      status: 'active',
      version: 1,
      document: canvasDocumentOf({
        nodes: canvas.nodes.map((node) => ({
          ...node,
          metadata: { ...node.metadata, mimeType: flags.contentType },
        })),
        media: canvas.media.map((media) => ({ ...media, mimeType: flags.contentType })),
      }),
    }),
    assetById: () => ({
      id: SOURCE_ASSET,
      status: flags.revoked ? 'deleted' : 'active',
      projectId: route.projectId,
    }),
    referenceFor: () => null,
    versionLinksForAsset: () => [link()],
    versionLinkByPlatformId: link,
    createOutbox: () => {},
    completeJob: (input: DepthCompleteInput) => {
      saved = {
        ...saved,
        status: 'succeeded',
        result: input.result,
        writeback: input.writeback,
        invocations: input.invocations,
      }
      return { outcome: 'succeeded', job: saved }
    },
    findJob: () => saved,
    findJobByKey: () => saved,
    createJob: (record: DepthJobRecord) => {
      if (saved) return { record: saved, created: false }
      flags.onCreate()
      saved = record
      return { record, created: true }
    },
    updatePendingJob: (_: unknown, id: string, patch: DepthPendingPatch) => {
      assert.equal(id, saved.id)
      if (saved.status !== 'pending') return null
      const values = JSON.parse(JSON.stringify(patch)) as Partial<DepthJobRecord>
      saved = { ...saved, ...values }
      return saved
    },
  }
}

test('工作片准备耗时不消耗首次提交后的 60 秒，截止后只取消原单一次', async (t) => {
  const f = fixture(t)
  f.flags.delay = 75000
  await f.submit()
  const job = f.store.findJob()
  assert.equal(Date.parse(job.deadlineAt) - Date.now(), 60000)
  assert.equal(Date.parse(job.submittedAt!), Date.now())
  await f.reconcile()
  assert.equal(f.store.findJob().status, 'pending')
  t.mock.timers.tick(60000)
  await f.reconcile()
  await f.reconcile()
  await f.submit()
  assert.equal(f.store.findJob().status, 'timed_out')
  assert.equal(f.counts.cancels, 1)
  assert.equal(f.counts.submits, 1)
})

test('校准时确认的档案版本约束首次提交，变化时零下载零送单，原键重放只接受原版本', async (t) => {
  const f = fixture(t)
  const expectedModel = { modelId: 'mk', configVersion: 2 }
  const stale = { ...body, expectedModel: { ...expectedModel, configVersion: 1 } }
  await assert.rejects(f.api.submit(route, stale), {
    code: 'INVALID_DEPTH_REQUEST',
    message: /模型配置已变化/,
  })
  assert.equal(f.counts.reads, 0)
  assert.equal(f.counts.uploads, 0)
  assert.equal(f.counts.submits, 0)
  assert.equal((await f.api.submit(route, { ...body, expectedModel })).status, 202)
  assert.equal((await f.api.submit(route, { ...body, expectedModel })).status, 200)
  await assert.rejects(f.api.submit(route, stale), { code: 'DEPTH_IDEMPOTENCY_CONFLICT' })
  await assert.rejects(f.submit(), { code: 'DEPTH_IDEMPOTENCY_CONFLICT' })
  assert.equal(f.counts.submits, 1)
})

test('同项目同键并发只准备一次，不同内容冲突，不增加上传或模型订单', async (t) => {
  const f = fixture(t)
  const [first, second] = await Promise.all([f.submit(), f.service().submit(route, body)])
  assert.deepEqual(
    [first.status, second.status].sort((a, b) => a - b),
    [200, 202],
  )
  assert.equal(f.counts.submits, 1)
  assert.equal(f.counts.uploads, 1)
  assert.equal(f.counts.reads, 1)
  await assert.rejects(f.api.submit(route, { ...body, frameCount: 29 }), {
    code: 'DEPTH_IDEMPOTENCY_CONFLICT',
  })
  assert.equal(f.counts.uploads, 1)
})

test('丢回执后查单暂未可见，重启只按原键找回，后续固定原单号', async (t) => {
  const f = fixture(t)
  f.flags.lost = true
  await f.submit()
  const id = f.store.findJob().id
  f.flags.missing = true
  const restarted = f.service()
  await restarted.reconcileJob(route, id)
  assert.equal(f.store.findJob().status, 'pending')
  f.flags.missing = false
  await restarted.reconcileJob(route, id)
  const entry = f.store.findJob().invocations[0]!
  assert.equal(entry.invocationId, 'original')
  assert.equal(entry.errorCode, undefined)
  await restarted.reconcileJob(route, id)
  await f.submit()
  assert.equal(f.counts.lookups, 2)
  assert.equal(f.counts.submits, 1)
  assert.equal(f.counts.uploads, 1)
  assert.equal(f.store.findJob().id, id)
})

test('准备过程中模型授权过期，拒绝首单，重获授权后可用原键提交', async (t) => {
  const f = fixture(t)
  f.flags.expiresAt = new Date(Date.now() + 5000).toISOString()
  f.flags.delay = 6000
  await assert.rejects(f.submit(), { code: 'INVALID_DEPTH_REQUEST' })
  assert.equal(f.counts.submits, 0)
  assert.equal(f.store.findJob(), undefined)
  f.flags.expiresAt = null
  assert.equal((await f.submit()).status, 202)
  assert.equal(f.counts.submits, 1)
})

test('工作片解码器不支持 WebM，读取和上传前明确拒绝', async (t) => {
  const f = fixture(t)
  f.flags.contentType = 'video/webm'
  await assert.rejects(f.submit(), { code: 'INVALID_DEPTH_REQUEST', message: /WebM|MP4/iu })
  assert.equal(f.counts.reads, 0)
  assert.equal(f.counts.uploads, 0)
  assert.equal(f.counts.submits, 0)
})

test('上传期间来源授权被撤回，禁止用已转存的工作片下单', async (t) => {
  const f = fixture(t)
  f.flags.afterUpload = () => {
    f.flags.revoked = true
  }
  await assert.rejects(f.submit(), { code: 'ASSET_FORBIDDEN' })
  assert.equal(f.counts.submits, 0)
  assert.equal(f.store.findJob(), undefined)
})

test('按键找回成功回执直接结算，后续查号失联也能重放原结果', async (t) => {
  const f = fixture(t)
  f.flags.lost = true
  await f.submit()
  const { work } = f.store.findJob().request as { work: { sample: object } }
  f.receipt.status = 'succeeded'
  f.receipt.output = {
    sample: work.sample,
    kind: 'video-depth',
    durationMs: 1000,
    codec: 'hevc',
    representation: 'relative-grayscale',
    artifact: {
      platformVersionId: 'depth',
      mediaType: 'video/mp4',
      digest: createHash('sha256').update(depth).digest('hex'),
      byteSize: depth.length,
    },
  }
  await f.reconcile()
  const job = f.store.findJob()
  assert.equal(job.status, 'succeeded', JSON.stringify(job.error))
  assert.equal(job.result?.frameCount, 30)
  const replay = await f.service().submit(route, body)
  assert.deepEqual((replay.body as { job: DepthJobRecord }).job.result, job.result)
  assert.equal(f.counts.submits, 1)
  assert.equal(f.counts.uploads, 2)
  assert.equal(f.counts.gets, 0)
})

test('入库已耗尽模型时限时不向中台提交过期任务', async (t) => {
  const f = fixture(t)
  f.flags.onCreate = () => t.mock.timers.tick(60000)
  await f.submit()
  assert.equal(f.counts.submits, 0)
  assert.equal(f.store.findJob().status, 'timed_out')
  await f.submit()
  assert.equal(f.counts.submits, 0)
})

test('首次提交迟到的失联通知不抹去另一实例已查到的原单号', async (t) => {
  const f = fixture(t)
  f.flags.lost = true
  f.flags.onSubmit = async () => {
    await f.service().reconcileJob(route, f.store.findJob().id)
  }
  await f.submit()
  assert.equal(f.store.findJob().invocations[0]?.invocationId, 'original')
  await f.reconcile()
  assert.equal(f.counts.submits, 1)
  assert.equal(f.counts.lookups, 1)
})

test('准备期间项目会话失效，不再以过期身份下单', async (t) => {
  const f = fixture(t)
  f.flags.afterUpload = () => {
    f.flags.sessionExpired = true
  }
  await assert.rejects(f.submit(), { code: 'SESSION_EXPIRED' })
  assert.equal(f.counts.submits, 0)
  assert.equal(f.store.findJob(), undefined)
})

test('独立模块并发创建以存储唯一键裁决，只送胜出工作片', async (t) => {
  const f = fixture(t)
  const replica = (await built('depth.service.js?replica')) as typeof import('../src/depth.service.ts')
  const results = await Promise.all([f.submit(), f.service(replica.DepthService).submit(route, body)])
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [200, 202],
  )
  assert.equal(f.counts.submits, 1)
  for (const r of results) assert.equal((r.body as { job: DepthJobRecord }).job.id, f.store.findJob().id)
  await f.reconcile()
  assert.equal(f.store.findJob().invocations[0]?.invocationId, 'original')
  t.diagnostic('独立模块共享持久化夹具，临时上传次数 ' + f.counts.uploads)
})
