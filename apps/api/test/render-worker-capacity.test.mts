import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SANDBOX_LIMITS } from '../src/render/sandbox-config.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../src/render/scratch.ts'
import {
  JOB_A,
  JOB_B,
  JOB_C,
  killRecordedChildren,
  readLinesIfExists,
  setFakeMode,
  withTempWorkRoot,
  writeFakeDocker,
} from './support/render-worker-harness.mts'
import { connectRaw, startWorker } from './support/render-worker-process.mts'
import {
  commandRequest,
  waitFor,
  waitForReservation,
  waitForReservationCount,
} from './support/render-worker-requests.mts'

async function exerciseConcurrencySteps(
  workRoot: string,
  script: string,
  scratch: SandboxScratch,
  socketPath: string,
): Promise<void> {
  const first = await connectRaw(socketPath)
  first.send(commandRequest(scratch, { requestId: '11111111', jobId: JOB_A }))
  await first.waitFor((frame) => frame.type === 'started')
  await waitFor('首个容器启动', () => (readLinesIfExists(`${script}.run.log`).length >= 1 ? true : undefined))
  const second = await connectRaw(socketPath)
  second.send(commandRequest(scratch, { requestId: '22222222', jobId: JOB_B }))
  const rejected = await second.waitFor((frame) => frame.type === 'error')
  assert.equal((rejected.error as { detail?: string }).detail, 'CAPACITY:CONCURRENCY')
  assert.equal(readLinesIfExists(`${script}.run.log`).length, 1)
  second.destroy()
  const container = await waitForReservation(workRoot, JOB_A)
  first.send({ type: 'cancel', requestId: '11111111' })
  const cancelled = await first.waitFor((frame) => frame.type === 'error')
  assert.equal((cancelled.error as { detail?: string }).detail, 'WORKER_CANCELLED')
  await first.closed
  await waitFor('取消后容器移除', () =>
    readLinesIfExists(`${script}.rm.log`).some((line) => line.includes(container.containerName))
      ? true
      : undefined,
  )
  await waitForReservationCount(workRoot, 0)
  setFakeMode(script, 'echo')
  const third = await connectRaw(socketPath)
  third.send(commandRequest(scratch, { requestId: '33333333', jobId: JOB_C }))
  const result = await third.waitFor((frame) => frame.type === 'result')
  assert.equal(result.exitCode, 0)
  third.destroy()
}

async function exerciseConcurrencyCapacity(
  workRoot: string,
  script: string,
  scratch: SandboxScratch,
): Promise<void> {
  const worker = startWorker(workRoot, script, { OPTISENSUS_RENDER_WORKER_MAX_CONCURRENCY: '1' })
  try {
    await worker.ready
    await exerciseConcurrencySteps(workRoot, script, scratch, worker.socketPath)
  } finally {
    await worker.stop()
    killRecordedChildren(script)
  }
}

test('渲染工作进程：并发、内存、tmpfs 与临时盘硬上限拒绝且不启动容器', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'sleep')
    const scratch = await createSandboxScratch(workRoot)
    try {
      await exerciseConcurrencyCapacity(workRoot, script, scratch)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  })
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'echo')
    const cases = capabilityCases()
    const scratch = await createSandboxScratch(workRoot)
    try {
      for (const [index, item] of cases.entries()) {
        await expectCapabilityRejection(workRoot, script, scratch, {
          index,
          env: item.env,
          detail: item.detail,
        })
      }
      assert.equal(readLinesIfExists(`${script}.run.log`).length, 0)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  })
})

function capabilityCases(): { env: Record<string, string>; detail: string }[] {
  return [
    {
      env: {
        OPTISENSUS_RENDER_WORKER_MAX_CONCURRENCY: '2',
        OPTISENSUS_RENDER_WORKER_MEMORY_BYTES: String(SANDBOX_LIMITS.memoryBytes - 1),
      },
      detail: 'CAPACITY:MEMORY',
    },
    {
      env: {
        OPTISENSUS_RENDER_WORKER_MAX_CONCURRENCY: '2',
        OPTISENSUS_RENDER_WORKER_MEMORY_BYTES: '4294967296',
        OPTISENSUS_RENDER_WORKER_TMPFS_BYTES: String(SANDBOX_LIMITS.tmpfsBytes - 1),
      },
      detail: 'CAPACITY:TMPFS',
    },
    {
      env: {
        OPTISENSUS_RENDER_WORKER_MAX_CONCURRENCY: '2',
        OPTISENSUS_RENDER_WORKER_MEMORY_BYTES: '4294967296',
        OPTISENSUS_RENDER_WORKER_TMPFS_BYTES: '1073741824',
        OPTISENSUS_RENDER_WORKER_TEMP_DISK_BYTES: String(SANDBOX_LIMITS.tempDiskBytes - 1),
      },
      detail: 'CAPACITY:TEMPDISK',
    },
  ]
}

type CapabilityExpectation = {
  index: number
  env: Record<string, string>
  detail: string
}

async function expectCapabilityRejection(
  workRoot: string,
  script: string,
  scratch: SandboxScratch,
  expectation: CapabilityExpectation,
): Promise<void> {
  const { index, env, detail } = expectation
  const worker = startWorker(workRoot, script, env, `capacity-${index}.sock`)
  try {
    await worker.ready
    const client = await connectRaw(worker.socketPath)
    client.send(commandRequest(scratch, { requestId: `abcdef0${index}`, jobId: JOB_A }))
    const frame = await client.waitFor((entry) => entry.type === 'error')
    assert.equal((frame.error as { code?: string }).code, 'RENDER_SANDBOX_UNAVAILABLE')
    assert.equal((frame.error as { detail?: string }).detail, detail)
    client.destroy()
  } finally {
    await worker.stop()
  }
}

test('渲染工作进程：UID/GID 与挂载属主不一致时拒绝启动容器', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'echo')
    const worker = startWorker(workRoot, script, {
      OPTISENSUS_RENDER_SANDBOX_UID: '12345',
      OPTISENSUS_RENDER_SANDBOX_GID: '23456',
    })
    await worker.ready
    const scratch = await createSandboxScratch(workRoot)
    try {
      const client = await connectRaw(worker.socketPath)
      client.send(commandRequest(scratch))
      const frame = await client.waitFor((entry) => entry.type === 'error')
      assert.equal((frame.error as { code?: string }).code, 'RENDER_SANDBOX_UNAVAILABLE')
      if (process.getuid?.() === 0) {
        assert.match(String((frame.error as { detail?: string }).detail ?? ''), /^MOUNT:/u)
      } else {
        assert.match(String((frame.error as { detail?: string }).detail ?? ''), /^MOUNT:identity:/u)
        assert.equal(readLinesIfExists(`${script}.run.log`).length, 0)
      }
      client.destroy()
      await waitForReservationCount(workRoot, 0)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
      await worker.stop()
    }
  })
})
