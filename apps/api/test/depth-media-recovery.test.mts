import type { DepthJobRecord } from '../src/depth-store-types.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { body, built, depth, fixture, route } from './depth-media-recovery-fixture.mts'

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
