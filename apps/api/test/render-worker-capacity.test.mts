import assert from 'node:assert/strict'
import { chown, stat } from 'node:fs/promises'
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
  mountsOf,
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

test('渲染工作进程：无法对齐挂载 UID/GID 时拒绝启动容器并释放预留', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'echo')
    const scratch = await createSandboxScratch(workRoot)
    const owner = await stat(scratch.inputDir)
    // root 能修正普通的属主差异。仅将工作目录与作业父目录交给降权子进程，保留原挂载属主。
    const identity = process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : undefined
    if (identity) {
      await chown(scratch.root, identity.uid, identity.gid)
      await chown(workRoot, identity.uid, identity.gid)
    }
    const worker = startWorker(
      workRoot,
      script,
      {
        OPTISENSUS_RENDER_SANDBOX_UID: owner.uid === 12345 ? '12346' : '12345',
        OPTISENSUS_RENDER_SANDBOX_GID: '23456',
      },
      'm',
      identity,
    )
    try {
      await worker.ready
      const client = await connectRaw(worker.socketPath)
      client.send(commandRequest(scratch))
      const frame = await client.waitFor((entry) => entry.type === 'error')
      assert.equal((frame.error as { code?: string }).code, 'RENDER_SANDBOX_UNAVAILABLE')
      assert.equal((frame.error as { detail?: string }).detail, 'MOUNT:identity:' + scratch.inputDir)
      assert.equal(readLinesIfExists(`${script}.run.log`).length, 0)
      assert.equal(
        client.frames.some((entry) => entry.type === 'started'),
        false,
      )
      const current = await stat(scratch.inputDir)
      assert.equal(current.uid, owner.uid)
      assert.equal(current.gid, owner.gid)
      client.destroy()
      await waitForReservationCount(workRoot, 0)
    } finally {
      await worker.stop()
      await cleanupSandboxScratch(scratch)
    }
  })
})

test('渲染工作进程：挂载 UID/GID 对齐后只启动一次并回收容器与预留', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'echo')
    const scratch = await createSandboxScratch(workRoot)
    const owner = await stat(scratch.inputDir)
    // macOS 的 /tmp 会让普通账号新建的目录继承 wheel 组。容器使用该账号实际的非特权组。
    const uid = owner.uid === 0 ? 12345 : owner.uid
    const gid = owner.uid === 0 ? 23456 : (process.getgid?.() ?? owner.gid)
    const worker = startWorker(
      workRoot,
      script,
      {
        OPTISENSUS_RENDER_SANDBOX_UID: String(uid),
        OPTISENSUS_RENDER_SANDBOX_GID: String(gid),
      },
      'm',
    )
    try {
      await worker.ready
      const client = await connectRaw(worker.socketPath)
      client.send(commandRequest(scratch))
      const result = await client.waitFor((entry) => entry.type === 'result')
      assert.equal(result.exitCode, 0)
      client.destroy()
      for (const mount of mountsOf(scratch)) {
        const actual = await stat(mount.hostPath)
        assert.equal(actual.uid, uid)
        assert.equal(actual.gid, gid)
      }
      const runs = readLinesIfExists(`${script}.run.log`)
      assert.equal(runs.length, 1)
      const args = runs[0]!.split(' ')
      assert.equal(args[args.indexOf('--user') + 1], `${uid}:${gid}`)
      assert.ok(args.includes('--name'))
      const name = args[args.indexOf('--name') + 1]
      assert.ok(name)
      assert.deepEqual(readLinesIfExists(`${script}.rm.log`), ['-f ' + name])
      await waitForReservationCount(workRoot, 0)
    } finally {
      await worker.stop()
      await cleanupSandboxScratch(scratch)
    }
  })
})
