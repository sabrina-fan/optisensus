import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contextOf, runOf, worldOf } from './support/book-creation-batch-retry-fixture.mts'

const { confirmFreeCreation } = (await import(
  new URL('../dist/book-creation-free-execute.js', import.meta.url).href
)) as typeof import('../src/book-creation-free-execute.ts')
const body = { confirmationId: 'confirm', billingDigest: 'a'.repeat(64) }
function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function setup() {
  const run = runOf({
    id: 'bcr_claim',
    mode: 'free',
    status: 'awaiting-confirmation',
    model: {
      profileKey: 'free-local',
      provider: 'synthetic',
      modelId: 'synthetic-free',
      configVersion: 1,
      displayName: '本地模型',
    },
    billing: { digest: body.billingDigest },
    confirmation: { id: body.confirmationId, digest: body.billingDigest },
  })
  const world = worldOf({ batchId: run.batchId!, items: [], runs: [run] })
  const ctx = contextOf(world)
  world.runtime.draftIndex = () => 0
  Object.assign(ctx.loaded.state.drafts[0]!, { script: '图书合成示例', audio: { duration: 5 } })
  return { world, ctx, confirm: () => confirmFreeCreation(ctx, world.runs.get(run.id)!, body) }
}

test('CY-012 已预留设计的同一单并发确认只启动一次配音对齐', async () => {
  const { ctx, confirm } = setup()
  const entered = signal()
  const release = signal()
  let starts = 0
  Object.assign(ctx.runtime.platform, {
    transcriptionCapability: async () => {
      if (++starts === 1) {
        entered.resolve()
        await release.promise
      }
      throw new Error('synthetic stop')
    },
  })
  const first = assert.rejects(confirm(), /synthetic stop/)
  await entered.promise
  try {
    await assert.rejects(confirm(), { code: 'BOOK_CREATION_STATE_INVALID' })
  } finally {
    release.resolve()
    await first
  }
  assert.equal(starts, 1)
})

import { createHash } from 'node:crypto'
import type { GatewayTextInput } from '../src/book-studio-gateway-text.ts'
const { generateGatewayText } = (await import(
  new URL('../dist/book-studio-gateway-text.js', import.meta.url).href
)) as typeof import('../src/book-studio-gateway-text.ts')

function simulatedGateway(ctx: ReturnType<typeof setup>['ctx']) {
  const bytes = Buffer.from('synthetic')
  const draft = ctx.loaded.state.drafts[0]!
  Object.assign(draft.audio!, {
    id: 'audio',
    versionId: 'v1',
    byteSize: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })
  Object.assign(ctx.loaded.detail.book, { title: '示例' })
  const submitted = signal()
  let sends = 0
  const queries: string[] = []
  const invocation = { status: 'running', invocationId: 'original', usage: null }

  const client = {
    submitInvocation: async () => {
      sends++
      submitted.resolve()
      return { invocation }
    },
    getInvocation: async (_: unknown, id: string) => {
      queries.push(id)
      return invocation
    },
  } as unknown as Parameters<typeof generateGatewayText>[0]['client']
  Object.assign(ctx.runtime.platform, {
    transcriptionCapability: async () => ({
      capability: (await ctx.runtime.platform.listFreeCapabilities(ctx.scope))[0],
      model: { profileKey: 'voice', parameters: {} },
    }),
    transcribe: async () => ({ sentences: [{ text: draft.script, words: [], beginMs: 0, endMs: 5000 }] }),
    downloadTransfer: async () => bytes,
    generateFreeText: async (_: unknown, input: GatewayTextInput) =>
      generateGatewayText({
        client,
        input,
        purpose: 'book.free',
        caller: { actorId: 'user', ownerNamespace: 'ns' },
        traceId: 'test',
        timeoutMessage: 'timeout',
        failedMessage: 'failed',
      }),
  })
  return { submitted, invocation, queries, sent: () => sends }
}

test('CY-012 60 秒后保留原单，禁止换单扣费，再确认只查原调用', async (t) => {
  const { ctx, world, confirm } = setup()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 })
  const { submitted, invocation, queries, sent } = simulatedGateway(ctx)
  const first = confirm()
  await Promise.race([submitted.promise, first])
  await Promise.resolve()
  t.mock.timers.tick(60001)
  await assert.rejects(first, { code: 'BOOK_AI_FAILED' })
  const saved = world.runs.get('bcr_claim')!
  assert.equal(saved.status, 'awaiting-confirmation')
  assert.equal(saved.render?.invocationId, 'original')
  const other = runOf({ ...saved, id: 'bcr_other', render: null })
  world.runs.set(other.id, other)
  await assert.rejects(confirmFreeCreation(ctx, other, body), { code: 'BOOK_CREATION_STATE_INVALID' })
  invocation.status = 'failed'
  const prior = queries.length
  await assert.rejects(confirm(), { code: 'BOOK_AI_FAILED' })
  assert.deepEqual(queries.slice(prior), ['original'])
  assert.equal(sent(), 1)
  assert.equal(world.runs.get(saved.id)?.status, 'failed')
})

const { withBatchLease } = (await import(
  new URL('../dist/book-creation-batch-lease.js', import.meta.url).href
)) as typeof import('../src/book-creation-batch-lease.ts')

test('CY-015 批次被接管后旧执行方不能上传，释放租约不覆盖业务错误', async () => {
  const { world, ctx } = setup()
  let uploads = 0
  Object.assign(ctx.runtime.platform, {
    upload: async () => {
      uploads++
    },
  })
  const original = new Error('synthetic render failed')
  const result = withBatchLease({ ...ctx, batchId: world.batch.id }, world.batch, true, async (owner) => {
    world.batch.summary.lease!.token = 'successor'
    await owner.runtime.platform.upload({} as never, {} as never).catch(() => undefined)
    throw original
  })
  await assert.rejects(result, (error) => error === original)
  assert.equal(uploads, 0)
  assert.equal(world.batch.summary.lease?.token, 'successor')
})

test('CY-012 成片已入稿但创作单尚未写完，再确认复用同一导出', async () => {
  const { world, confirm } = setup()
  const existing = {
    id: 'final-existing',
    creation: {
      runId: 'bcr_claim',
      mode: 'free',
      free: {
        invocationId: 'original',
        confirmation: { id: body.confirmationId, digest: body.billingDigest },
      },
      summary: {},
      rhythm: [],
    },
  }
  world.exports.push(existing)
  const result = await confirm()
  assert.equal(result.run.status, 'completed')
  assert.equal(result.run.draftExportId, 'final-existing')
  assert.equal(result.run.render?.invocationId, 'original')
})

test('CY-012 修正单待查时即使报价已变也只查修正单，不重发首单', async () => {
  const { ctx, world, confirm } = setup()
  const { queries, sent, invocation } = simulatedGateway(ctx)
  const run = world.runs.get('bcr_claim')!
  run.render = {
    stage: 'model-pending',
    invocationId: 'repair',
    attempts: [{ invocationId: 'first', usage: null, userSha256: 'a'.repeat(64) }],
    userSha256: 'b'.repeat(64),
  }
  Object.assign(ctx.runtime.platform, { listFreeCapabilities: async () => [] })
  invocation.invocationId = 'repair'
  invocation.status = 'failed'
  await assert.rejects(confirm(), { code: 'BOOK_AI_FAILED' })
  assert.deepEqual(queries, ['repair'])
  assert.equal(sent(), 0)
  assert.equal(world.runs.get(run.id)?.status, 'failed')
})

test('CY-015 心跳失败后即使旧租约尚未到期也不能继续写入或渲染', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() })
  const { ctx, world } = setup()
  const write = Object.getOwnPropertyDescriptor(ctx.store, 'updateBatch')!
    .value as typeof ctx.store.updateBatch
  let fail = false
  ctx.store.updateBatch = async (...args) => {
    if (fail) {
      fail = false
      throw new Error('synthetic heartbeat')
    }
    return write(...args)
  }
  let renders = 0
  Object.assign(world.runtime, {
    renderer: {
      renderFilm: async () => {
        renders++
      },
    },
  })
  const task = withBatchLease({ ...ctx, batchId: world.batch.id }, world.batch, false, async (owner) => {
    fail = true
    t.mock.timers.tick(10001)
    await new Promise<void>((done) => setImmediate(done))
    await owner.runtime.renderer.renderFilm({} as never).catch(() => undefined)
    await owner.store
      .createRun(ctx.scope, runOf({ id: 'bcr_lost', status: 'awaiting-confirmation' }))
      .catch(() => undefined)
  })
  await assert.rejects(task, { code: 'BOOK_CREATION_BATCH_RUNNING' })
  assert.equal(renders, 0)
  assert.equal(world.runs.has('bcr_lost'), false)
})

function stagedUploadDraft(ctx: ReturnType<typeof setup>['ctx']) {
  const draft = ctx.loaded.state.drafts[0]!
  Object.assign(draft, {
    id: 'draft-1',
    title: '合成',
    category: 'other',
    pageRefs: [1],
    styleIds: [],
    referenceVideo: null,
    scenes: [],
    layouts: [],
    approved: null,
    exports: [],
    revision: 1,
    audio: { duration: 5, contentType: 'audio/wav', fileName: 'audio.wav' },
    locked: { captions: [], frames: 125, fps: 25, revision: 1 },
  })
  return draft
}

async function uploadFixture() {
  const { ctx, world } = setup()
  const draft = stagedUploadDraft(ctx)
  let lost = false
  const uploads: string[] = []
  Object.assign(ctx.runtime.platform, {
    upload: async (_: unknown, target: { fileName: string }) => {
      uploads.push(target.fileName)
      return { versionId: 'version' }
    },
  })
  const priorRun = { ...world.runs.get('bcr_claim')! }
  const find = Object.getOwnPropertyDescriptor(ctx.store, 'findRun')!.value as typeof ctx.store.findRun
  ctx.store.findRun = async (...args) => {
    if (lost) return { ...priorRun, version: 3 }
    return find.apply(ctx.store, args)
  }
  const { withFreeClaim } = (await import(
    new URL('../dist/book-creation-free-claim.js', import.meta.url).href
  )) as typeof import('../src/book-creation-free-claim.ts')
  const { finalizeFreeRender } = (await import(
    new URL('../dist/book-creation-free-finalize.js', import.meta.url).href
  )) as typeof import('../src/book-creation-free-finalize.ts')
  const input = {
    run: priorRun,
    output: {
      name: '合成',
      concept: '合成',
      source: '',
      check: { exports: [], nodes: [] },
      direction: {},
    } as never,
    confirmation: { id: body.confirmationId, digest: body.billingDigest },
    invocationId: 'original',
    usage: null,
    brief: '',
  }
  const prepared = {
    current: ctx.loaded,
    draft,
    locked: draft.locked!,
    audioBytes: Buffer.from('audio'),
    index: 0,
  }
  return {
    ctx,
    priorRun,
    uploads,
    input,
    prepared,
    withFreeClaim,
    finalizeFreeRender,
    lose: () => {
      lost = true
    },
  }
}

test('CY-012 渲染完成后失租，已生成的视频不上传也不入稿', async () => {
  const f = await uploadFixture()
  await assert.rejects(
    f.withFreeClaim(f.ctx, f.priorRun, async (owner) => {
      f.lose()
      return f.finalizeFreeRender({ ...f.input, ctx: owner }, f.prepared, {
        bytes: Buffer.from('video'),
        duration: 5,
        frames: 125,
        width: 1080,
        height: 1920,
        fps: 25,
        evidence: {} as never,
      })
    }),
    { code: 'BOOK_CREATION_STATE_INVALID' },
  )
  assert.deepEqual(f.uploads, [])
})
