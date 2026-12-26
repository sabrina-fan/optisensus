import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { setFakeMode, withTempWorkRoot, writeFakeDocker } from './support/render-worker-harness.mts'
import { connectRaw, startWorker } from './support/render-worker-process.mts'
import { streamRequest, waitForReservationCount } from './support/render-worker-requests.mts'

test('渲染工作进程：Chromium 流式协议复用私有 IPC 的 stdin/stdout/exit 边界', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'stream')
    const worker = startWorker(workRoot, script)
    await worker.ready
    const scratch = await createSandboxScratch(workRoot)
    try {
      const client = await connectRaw(worker.socketPath)
      client.send(streamRequest(scratch))
      await client.waitFor((frame) => frame.type === 'started')
      client.send({
        type: 'stdin',
        requestId: '87654321',
        data: Buffer.from('ping\n', 'utf8').toString('base64'),
      })
      client.send({ type: 'close-stdin', requestId: '87654321' })
      await client.waitFor((frame) => frame.type === 'closed')
      const stdout = client.frames.find((frame) => frame.type === 'stdout')
      assert.ok(stdout !== undefined)
      assert.equal(Buffer.from(String(stdout.data), 'base64').toString('utf8'), 'stream:ping\n')
      const exit = client.frames.find((frame) => frame.type === 'exit')
      assert.equal(exit?.code, 0)
      assert.equal(exit?.signal, null)
      client.destroy()
      await waitForReservationCount(workRoot, 0)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
      await worker.stop()
    }
  })
})

test('渲染工作进程：Chromium 流式输出超过上限时受控终止', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'big')
    const worker = startWorker(workRoot, script, {
      OPTISENSUS_RENDER_WORKER_MAX_OUTPUT_BYTES: '1024',
    })
    await worker.ready
    const scratch = await createSandboxScratch(workRoot)
    try {
      const client = await connectRaw(worker.socketPath)
      client.send(streamRequest(scratch))
      const error = await client.waitFor((frame) => frame.type === 'error')
      assert.equal((error.error as { code?: string }).code, 'RENDER_FAILED')
      assert.match(String((error.error as { message?: string }).message ?? ''), /输出超过大小上限/u)
      await client.closed
      await waitForReservationCount(workRoot, 0)
      client.destroy()
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
      await worker.stop()
    }
  })
})
