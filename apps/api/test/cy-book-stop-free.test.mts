import { deferred } from './support/worker-platform-proxy.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { contextOf, runOf, worldOf } from './support/book-creation-batch-retry-fixture.mts'
import type { GatewayTextInput } from '../src/book-studio-gateway-text.ts'
const { confirmFreeCreation } = (await import(
  new URL('../dist/book-creation-free-execute.js', import.meta.url).href
)) as typeof import('../src/book-creation-free-execute.ts')
const { generateGatewayText } = (await import(
  new URL('../dist/book-studio-gateway-text.js', import.meta.url).href
)) as typeof import('../src/book-studio-gateway-text.ts')
const { creationStopOperation } = (await import(
  new URL('../dist/book-creation-stop.js', import.meta.url).href
)) as typeof import('../src/book-creation-stop.ts')
function setup() {
  const body = { confirmationId: 'confirm', billingDigest: 'a'.repeat(64) }
  const run = runOf({
    id: 'bcr_stop',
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
  const bytes = Buffer.from('合成配音')
  const script = '图书合成示例'
  Object.assign(ctx.loaded.state.drafts[0]!, {
    script,
    audio: {
      duration: 5,
      id: 'stop-audio-v2',
      versionId: 'v1',
      byteSize: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
  })
  Object.assign(ctx.loaded.detail.book, { title: '合成书' })
  Object.assign(ctx.runtime.platform, {
    transcriptionCapability: async () => ({
      capability: (await ctx.runtime.platform.listFreeCapabilities(ctx.scope))[0],
      model: { profileKey: 'voice', parameters: {} },
    }),
    transcribe: async () => ({ sentences: [{ text: script, words: [], beginMs: 0, endMs: 5000 }] }),
    downloadTransfer: async () => bytes,
  })
  return {
    ctx,
    read: () => world.runs.get(run.id)!,
    confirm: () => confirmFreeCreation(ctx, world.runs.get(run.id)!, body),
    stop: () =>
      creationStopOperation(
        ctx.runtime,
        { workspaceId: 'ws', workbench: 'cy', cookieHeader: undefined },
        ctx.bookId,
        run.id,
        {},
      ),
  }
}
function simulateModel(ctx: ReturnType<typeof setup>['ctx'], outcome: string) {
  const gate = deferred()
  const accepted = deferred()
  const sends: string[] = []
  const cancellations: string[] = []
  const usage = { providerFeeMicros: 1700 }
  const client = {
    submitInvocation: async (_: unknown, request: { idempotencyKey: string }) => {
      sends.push(request.idempotencyKey)
      accepted.resolve()
      await gate.promise
      return { invocation: { invocationId: 'original', status: 'running' } }
    },
    cancelInvocation: async (_: unknown, id: string) => {
      cancellations.push(id)
      if (outcome === 'unknown') throw new Error('回执中断')
      return {
        invocationId: id,
        status: outcome,
        usage: outcome === 'succeeded' ? usage : null,
        output: { text: '迟到的无效内容' },
      }
    },
    getInvocation: async () => {
      throw new Error('原单查询超时')
    },
  } as unknown as Parameters<typeof generateGatewayText>[0]['client']
  Object.assign(ctx.runtime.platform, {
    generateFreeText: (_: unknown, input: GatewayTextInput) =>
      generateGatewayText({
        client,
        input,
        purpose: 'book.free',
        caller: { ownerNamespace: 'ns', actorId: 'user' },
        traceId: 'stop',
        failedMessage: 'failed',
        timeoutMessage: 'timeout',
      }),
  })
  return { gate, accepted, sends, cancellations, usage }
}

for (const outcome of ['cancelled', 'succeeded', 'unknown']) {
  test('CY-012 停止已受理模型，原单回执 ' + outcome, { timeout: 5000 }, async () => {
    const { ctx, read, confirm, stop } = setup()
    const { gate, accepted, sends, cancellations, usage } = simulateModel(ctx, outcome)
    const first = confirm()
    await Promise.race([accepted.promise, first])
    try {
      assert.equal((await stop()).status, 202)
      assert.equal((await stop()).status, 202)
    } finally {
      gate.resolve()
    }
    await assert.rejects(first, { code: 'BOOK_CREATION_STOPPED' })
    await assert.rejects(confirm(), { code: 'BOOK_CREATION_STATE_INVALID' })
    assert.deepEqual(sends, ['book-free-bcr_stop'])
    assert.deepEqual(cancellations, ['original'])
    assert.deepEqual(
      [read().status, read().errorCode, read().draftExportId, read().render?.leaseUntil],
      ['failed', 'BOOK_CREATION_STOPPED', null, undefined],
    )
    assert.deepEqual(read().render?.modelReceipt, {
      invocationId: 'original',
      status: outcome,
      usage: outcome === 'succeeded' ? usage : null,
    })
    assert.deepEqual(ctx.loaded.state.drafts[0]!.exports, [])
  })
}

test('CY-015 停止已落单但批次未更新，恢复不换单，迟到成功不能入工程', async () => {
  const { itemOf } = await import('./support/book-creation-batch-retry-fixture.mts')
  const { runBatchItems } = (await import(
    new URL('../dist/book-creation-batch-runner.js', import.meta.url).href
  )) as typeof import('../src/book-creation-batch-runner.ts')
  const { syncConfirmedFreeBatch } = (await import(
    new URL('../dist/book-creation-batch-sync.js', import.meta.url).href
  )) as typeof import('../src/book-creation-batch-sync.ts')
  const run = runOf({ id: 'bcr_interrupted', status: 'failed', errorCode: 'BOOK_CREATION_STOPPED' })
  const item = itemOf({ index: 1, draftId: run.draftId, status: 'running', runId: run.id })
  const world = worldOf({ batchId: run.batchId!, items: [item], runs: [run] })
  const ctx = contextOf(world)
  await runBatchItems({ ...ctx, batchId: world.batch.id })
  assert.equal(world.batch.items[0]!.status, 'cancelled')
  assert.equal(world.productionStarts, 0)
  const before = structuredClone(world.batch.items)
  await syncConfirmedFreeBatch({
    ctx,
    run,
    confirmed: { loaded: ctx.loaded, run: { ...run, status: 'completed', draftExportId: 'late' } },
  })
  assert.deepEqual(world.batch.items, before)
})
