import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../src/render/scratch.ts'
import { readWorkerOwnerScope } from '../src/render/worker-state.ts'
import {
  JOB_A,
  JOB_B,
  JOB_C,
  inspectFixture,
  killRecordedChildren,
  readLinesIfExists,
  setFakeMode,
  withTempWorkRoot,
  writeFakeDocker,
} from './support/render-worker-harness.mts'
import {
  connectRaw,
  startWorker,
  type RawClient,
  type WorkerProcess,
} from './support/render-worker-process.mts'
import {
  commandRequest,
  ledgerEntries,
  waitFor,
  waitForReservation,
  waitForReservationCount,
  type LedgerEntry,
} from './support/render-worker-requests.mts'

type RunningWorker = {
  worker: WorkerProcess
  client: RawClient
  reservation: LedgerEntry
}

type RunningWorkerRequest = {
  socketName: string
  requestId: string
  jobId: string
}

async function startRunningWorker(
  workRoot: string,
  script: string,
  scratch: SandboxScratch,
  request: RunningWorkerRequest,
): Promise<RunningWorker> {
  const { socketName, requestId, jobId } = request
  const worker = startWorker(workRoot, script, {}, socketName)
  await worker.ready
  const client = await connectRaw(worker.socketPath)
  client.send(commandRequest(scratch, { requestId, jobId }))
  await client.waitFor((frame) => frame.type === 'started')
  const reservation = await waitForReservation(workRoot, jobId)
  return { worker, client, reservation }
}

function waitForChildExit(child: WorkerProcess['child']): Promise<boolean> {
  return new Promise<boolean>((resolveExit) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolveExit(true)
      return
    }
    const timer = setTimeout(() => resolveExit(false), 2_000)
    timer.unref?.()
    child.once('exit', () => {
      clearTimeout(timer)
      resolveExit(true)
    })
  })
}

function writeCrashInspectFixtures(
  script: string,
  first: LedgerEntry,
  second: LedgerEntry,
  ownerScope: string,
): { idA: string; idB: string; idC: string } {
  const idA = 'aaaaaaaaaaaa'
  const idB = 'bbbbbbbbbbbb'
  const idC = 'cccccccccccc'
  writeFileSync(`${script}.ps`, `${idA}\n${idB}\n${idC}\n`)
  writeFileSync(
    `${script}.inspect.${idA}`,
    inspectFixture(idA, first.containerName, first.jobId, Date.now(), { ownerScope }),
  )
  writeFileSync(
    `${script}.inspect.${idB}`,
    inspectFixture(idB, second.containerName, second.jobId, Date.now() - 3_600_000, { ownerScope }),
  )
  writeFileSync(
    `${script}.inspect.${idC}`,
    inspectFixture(idC, 'optisensus-render-foreign-work-root', JOB_C, Date.now() - 3_600_000, {
      ownerScope: 'f'.repeat(64),
      status: 'exited',
    }),
  )
  return { idA, idB, idC }
}

function assertCrashReap(
  script: string,
  workRoot: string,
  ids: { idA: string; idB: string; idC: string },
  ownerScope: string,
): void {
  const removed = readLinesIfExists(`${script}.rm.log`)
  assert.ok(
    readLinesIfExists(`${script}.argv.log`).some((line) =>
      line.includes(`label=optisensus.render.owner=${ownerScope}`),
    ),
    '启动回收查询必须限定持久 owner scope',
  )
  assert.ok(
    removed.some((line) => line.includes(ids.idA)),
    `预期回收 A 容器：${removed.join(' | ')}`,
  )
  assert.equal(
    removed.some((line) => line.includes(ids.idB)),
    false,
    `不得误伤存活进程 B 的容器：${removed.join(' | ')}`,
  )
  assert.equal(
    removed.some((line) => line.includes(ids.idC)),
    false,
    `不得跨工作根删除其他 owner scope 的容器：${removed.join(' | ')}`,
  )
  const remaining = ledgerEntries(workRoot)
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0]?.jobId, JOB_B)
}

async function cancelRunningClient(client: RawClient, requestId: string): Promise<void> {
  client.send({ type: 'cancel', requestId })
  await client.waitFor((frame) => frame.type === 'error')
  await client.closed
}

async function exerciseCrashRecovery(
  workRoot: string,
  script: string,
  scratch: SandboxScratch,
): Promise<void> {
  const started: WorkerProcess[] = []
  try {
    const first = await startRunningWorker(workRoot, script, scratch, {
      socketName: 'worker-a.sock',
      requestId: 'aaaaaaaa',
      jobId: JOB_A,
    })
    started.push(first.worker)
    const second = await startRunningWorker(workRoot, script, scratch, {
      socketName: 'worker-b.sock',
      requestId: 'bbbbbbbb',
      jobId: JOB_B,
    })
    started.push(second.worker)
    await first.worker.stop('SIGKILL')
    assert.equal(await waitForChildExit(first.worker.child), true)
    const ownerScope = await readWorkerOwnerScope(workRoot)
    const ids = writeCrashInspectFixtures(script, first.reservation, second.reservation, ownerScope)
    const workerC = startWorker(workRoot, script, {}, 'worker-c.sock')
    started.push(workerC)
    await workerC.ready
    assert.equal(await readWorkerOwnerScope(workRoot), ownerScope)
    assertCrashReap(script, workRoot, ids, ownerScope)
    await cancelRunningClient(second.client, 'bbbbbbbb')
  } finally {
    for (const worker of started) await worker.stop()
  }
}

test('渲染工作进程：崩溃恢复按账本立即回收遗留容器，且不误伤其他存活进程的活跃容器', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'sleep')
    const scratch = await createSandboxScratch(workRoot)
    try {
      await exerciseCrashRecovery(workRoot, script, scratch)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
      killRecordedChildren(script)
    }
  })
})

async function waitForRemovedContainer(script: string, containerName: string): Promise<void> {
  await waitFor(`容器移除 ${containerName}`, () =>
    readLinesIfExists(`${script}.rm.log`).some((line) => line.includes(containerName)) ? true : undefined,
  )
}

async function exerciseCancellation(
  workRoot: string,
  script: string,
  scratch: SandboxScratch,
  socketPath: string,
): Promise<void> {
  const cancelling = await connectRaw(socketPath)
  cancelling.send(commandRequest(scratch, { requestId: '11111111', jobId: JOB_A }))
  await cancelling.waitFor((frame) => frame.type === 'started')
  const containerA = await waitForReservation(workRoot, JOB_A)
  cancelling.send({ type: 'cancel', requestId: '11111111' })
  const cancelError = await cancelling.waitFor((frame) => frame.type === 'error')
  assert.equal((cancelError.error as { detail?: string }).detail, 'WORKER_CANCELLED')
  await cancelling.closed
  await waitForRemovedContainer(script, containerA.containerName)
  await waitForReservationCount(workRoot, 0)

  const early = await connectRaw(socketPath)
  const earlyRequest = commandRequest(scratch, { requestId: '88888888', jobId: JOB_C })
  early.sendRaw(
    `${JSON.stringify(earlyRequest)}\n${JSON.stringify({ type: 'cancel', requestId: '88888888' })}\n`,
  )
  const earlyError = await early.waitFor((frame) => frame.type === 'error')
  assert.equal((earlyError.error as { detail?: string }).detail, 'WORKER_CANCELLED')
  await early.closed
  await waitForReservationCount(workRoot, 0)

  const disconnecting = await connectRaw(socketPath)
  disconnecting.send(commandRequest(scratch, { requestId: '22222222', jobId: JOB_B }))
  await disconnecting.waitFor((frame) => frame.type === 'started')
  const containerB = await waitForReservation(workRoot, JOB_B)
  disconnecting.destroy()
  await waitForRemovedContainer(script, containerB.containerName)
  await waitForReservationCount(workRoot, 0)
}

test('渲染工作进程：客户端取消/断连终止容器并释放容量，超时、输出上限与退出码受控', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'sleep')
    const worker = startWorker(workRoot, script, { OPTISENSUS_RENDER_WORKER_MAX_CONCURRENCY: '1' })
    await worker.ready
    const scratch = await createSandboxScratch(workRoot)
    try {
      await exerciseCancellation(workRoot, script, scratch, worker.socketPath)
      await exerciseFailureOutcomes(workRoot, script, scratch, worker.socketPath)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
      await worker.stop()
      killRecordedChildren(script)
    }
  })
})

type ExpectedFailure = { code: string; detail?: string; message?: RegExp }

async function expectCommandError(
  workRoot: string,
  socketPath: string,
  request: Record<string, unknown>,
  expected: ExpectedFailure,
): Promise<void> {
  const client = await connectRaw(socketPath)
  client.send(request)
  const frame = await client.waitFor((entry) => entry.type === 'error')
  const error = frame.error as { code?: string; detail?: string; message?: string }
  assert.equal(error.code, expected.code)
  if (expected.detail !== undefined) assert.equal(error.detail, expected.detail)
  if (expected.message !== undefined) assert.match(String(error.message ?? ''), expected.message)
  client.destroy()
  await waitForReservationCount(workRoot, 0)
}

async function exerciseFailureOutcomes(
  workRoot: string,
  script: string,
  scratch: SandboxScratch,
  socketPath: string,
): Promise<void> {
  setFakeMode(script, 'big')
  await expectCommandError(
    workRoot,
    socketPath,
    commandRequest(scratch, { requestId: '33333333', jobId: JOB_C, maxOutputBytes: 1024 }),
    { code: 'RENDER_FAILED', message: /输出超过大小上限/u },
  )
  setFakeMode(script, 'fail3')
  await expectCommandError(
    workRoot,
    socketPath,
    commandRequest(scratch, { requestId: '44444444', jobId: JOB_A }),
    {
      code: 'RENDER_FAILED',
      detail: 'boom',
    },
  )
  setFakeMode(script, 'fail127')
  await expectCommandError(
    workRoot,
    socketPath,
    commandRequest(scratch, { requestId: '55555555', jobId: JOB_B }),
    {
      code: 'RENDER_DEPENDENCY_MISSING',
      detail: 'missing',
    },
  )
  setFakeMode(script, 'sleep')
  await expectCommandError(
    workRoot,
    socketPath,
    commandRequest(scratch, { requestId: '66666666', jobId: JOB_C, timeoutMs: 250 }),
    { code: 'RENDER_TIMEOUT' },
  )
  setFakeMode(script, 'echo')
  const finalClient = await connectRaw(socketPath)
  finalClient.send(commandRequest(scratch, { requestId: '77777777', jobId: JOB_A }))
  const result = await finalClient.waitFor((frame) => frame.type === 'result')
  assert.equal(result.exitCode, 0)
  finalClient.destroy()
}

test('渲染工作进程：容器运行时无法启动时返回沙箱错误并释放容量', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    const worker = startWorker(workRoot, script, {
      OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: '/nonexistent/optisensus-render-docker',
    })
    await worker.ready
    const scratch = await createSandboxScratch(workRoot)
    try {
      const client = await connectRaw(worker.socketPath)
      client.send(commandRequest(scratch))
      const frame = await client.waitFor((entry) => entry.type === 'error')
      assert.equal((frame.error as { code?: string }).code, 'RENDER_SANDBOX_UNAVAILABLE')
      assert.match(String((frame.error as { detail?: string }).detail ?? ''), /^SANDBOX_DRIVER:docker:/u)
      client.destroy()
      await waitForReservationCount(workRoot, 0)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
      await worker.stop()
    }
  })
})
