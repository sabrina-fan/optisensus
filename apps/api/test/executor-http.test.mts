import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient, type ApiResponse } from './support/identity-http-client.mts'
import { startTaskHarness, type TaskHarness, type TaskScenario } from './support/tasks-http-harness.mts'

type Resources = {
  cpuCores: number
  memoryBytes: number
  tempDiskBytes: number
  gpuSlots: number
  gpuMemoryBytes: number
}

type JobView = {
  id: string
  queue: string
  heavy: boolean
  status: string
  resources: Resources
  reserved: Resources
  queueSeq: number
  createdAt: string
  startedAt: string | null
  terminalAt: string | null
  errorCode: string | null
}

type QueueView = {
  queue: string
  capacity: Resources & { maxActive: number; maxQueued: number; heavyMaxActive: number }
  jobs: JobView[]
}

type ExecutorClient = {
  create(body: unknown): Promise<ApiResponse>
  queues(): Promise<ApiResponse>
  get(jobId: string): Promise<ApiResponse>
  start(jobId: string): Promise<ApiResponse>
  complete(jobId: string): Promise<ApiResponse>
  cancel(jobId: string): Promise<ApiResponse>
}

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

function clientFor(sc: TaskScenario): ExecutorClient {
  const prefix = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/executor`
  const request = (method: string, path: string, body?: unknown): Promise<ApiResponse> => {
    return createApiClient(h.base).request(`${prefix}${path}`, {
      method,
      cookie: sc.group.account.cookie,
      ...(body === undefined ? {} : { body }),
    })
  }
  return {
    create: (body) => request('POST', '/jobs', body),
    queues: () => request('GET', '/queues'),
    get: (jobId) => request('GET', `/jobs/${jobId}`),
    start: (jobId) => request('POST', `/jobs/${jobId}/start`),
    complete: (jobId) => request('POST', `/jobs/${jobId}/complete`),
    cancel: (jobId) => request('POST', `/jobs/${jobId}/cancel`),
  }
}

async function createdJob(client: ExecutorClient, body: unknown): Promise<JobView> {
  const response = await client.create(body)
  assert.equal(response.status, 201, `创建执行任务失败: ${response.text}`)
  const parsed = response.body as { status: string; job: JobView }
  assert.equal(parsed.status, 'ok')
  return parsed.job
}

function errorCode(response: ApiResponse): string {
  return (response.body as { code: string }).code
}

function queueOf(body: unknown, queue: string): QueueView {
  const queues = (body as { queues: QueueView[] }).queues
  const found = queues.find((entry) => entry.queue === queue)
  assert.ok(found, `缺少队列 ${queue}`)
  return found
}

const GIB = 1024 ** 3

const zeroResources: Resources = {
  cpuCores: 0,
  memoryBytes: 0,
  tempDiskBytes: 0,
  gpuSlots: 0,
  gpuMemoryBytes: 0,
}

function resourceBody(overrides: Partial<Resources> = {}): Resources {
  return {
    cpuCores: 1,
    memoryBytes: GIB,
    tempDiskBytes: GIB,
    gpuSlots: 0,
    gpuMemoryBytes: 0,
    ...overrides,
  }
}

test('渲染与浏览器队列分别限流 CPU、内存与临时盘', async () => {
  const sc = await h.scenario('ic')
  const client = clientFor(sc)
  const render = await createdJob(client, {
    queue: 'render',
    resources: resourceBody({ cpuCores: 4 }),
  })
  assert.equal(render.queue, 'render')
  assert.equal(render.status, 'queued')
  assert.deepEqual(render.reserved, render.resources)

  const cpuFull = await client.create({ queue: 'render', resources: resourceBody() })
  assert.equal(cpuFull.status, 429)
  assert.equal(errorCode(cpuFull), 'EXECUTOR_RESOURCE_EXHAUSTED')

  const browser = await createdJob(client, {
    queue: 'browser',
    resources: resourceBody({ cpuCores: 3 }),
  })
  assert.equal(browser.queue, 'browser')
  const browserDiskFull = await client.create({
    queue: 'browser',
    resources: resourceBody({ tempDiskBytes: 2 * GIB }),
  })
  assert.equal(browserDiskFull.status, 429)
  assert.equal(errorCode(browserDiskFull), 'EXECUTOR_RESOURCE_EXHAUSTED')

  const cancelled = await client.cancel(render.id)
  assert.equal(cancelled.status, 200)
  const cancelledJob = (cancelled.body as { job: JobView }).job
  assert.equal(cancelledJob.status, 'cancelled')
  assert.deepEqual(cancelledJob.reserved, zeroResources)
  const memoryTooLarge = await client.create({
    queue: 'render',
    resources: resourceBody({ memoryBytes: 5 * GIB }),
  })
  assert.equal(memoryTooLarge.status, 429)
  assert.equal(errorCode(memoryTooLarge), 'EXECUTOR_RESOURCE_EXHAUSTED')
  const renderAgain = await createdJob(client, {
    queue: 'render',
    resources: resourceBody({ cpuCores: 4 }),
  })
  assert.equal(renderAgain.queue, 'render')

  await client.cancel(browser.id)
  const browserAgain = await createdJob(client, {
    queue: 'browser',
    resources: resourceBody({ tempDiskBytes: 2 * GIB }),
  })
  assert.equal(browserAgain.queue, 'browser')
})

test('模型队列按 GPU 槽位与显存限流，取消后释放资源池', async () => {
  const sc = await h.scenario('ic')
  const client = clientFor(sc)
  const model = await createdJob(client, {
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 6 * GIB }),
  })
  assert.equal(model.queue, 'model')
  const gpuFull = await client.create({
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 2 * GIB }),
  })
  assert.equal(gpuFull.status, 429)
  assert.equal(errorCode(gpuFull), 'EXECUTOR_RESOURCE_EXHAUSTED')

  const invalidGpu = await client.create({
    queue: 'model',
    resources: resourceBody({ gpuMemoryBytes: GIB }),
  })
  assert.equal(invalidGpu.status, 400)
  assert.equal(errorCode(invalidGpu), 'INVALID_INPUT')

  const cancelled = await client.cancel(model.id)
  assert.equal(cancelled.status, 200)
  const vramTooLarge = await client.create({
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 9 * GIB }),
  })
  assert.equal(vramTooLarge.status, 429)
  assert.equal(errorCode(vramTooLarge), 'EXECUTOR_RESOURCE_EXHAUSTED')
  const modelAgain = await createdJob(client, {
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 8 * GIB }),
  })
  assert.equal(modelAgain.queue, 'model')
})

test('大任务单并发启动，完成后释放；其他队列不受影响', async () => {
  const sc = await h.scenario('cy')
  const client = clientFor(sc)
  const heavyA = await createdJob(client, {
    queue: 'render',
    heavy: true,
    resources: resourceBody(),
  })
  const heavyB = await createdJob(client, {
    queue: 'render',
    heavy: true,
    resources: resourceBody(),
  })
  const browser = await createdJob(client, {
    queue: 'browser',
    resources: resourceBody(),
  })

  const startedA = await client.start(heavyA.id)
  assert.equal(startedA.status, 200)
  const runningA = (startedA.body as { job: JobView }).job
  assert.equal(runningA.status, 'running')
  assert.ok(runningA.startedAt !== null)

  const limitedB = await client.start(heavyB.id)
  assert.equal(limitedB.status, 429)
  assert.equal(errorCode(limitedB), 'EXECUTOR_CAPACITY_LIMITED')
  const pendingB = await client.get(heavyB.id)
  assert.equal((pendingB.body as { job: JobView }).job.status, 'queued')

  const startedBrowser = await client.start(browser.id)
  assert.equal(startedBrowser.status, 200)

  const completedA = await client.complete(heavyA.id)
  assert.equal(completedA.status, 200)
  const doneA = (completedA.body as { job: JobView }).job
  assert.equal(doneA.status, 'succeeded')
  assert.deepEqual(doneA.reserved, zeroResources)
  assert.ok(doneA.terminalAt !== null)

  const startedB = await client.start(heavyB.id)
  assert.equal(startedB.status, 200)
  const cancelledB = await client.cancel(heavyB.id)
  assert.equal(cancelledB.status, 200)
  assert.equal((cancelledB.body as { job: JobView }).job.status, 'cancelled')
  const conflict = await client.start(heavyB.id)
  assert.equal(conflict.status, 409)
  assert.equal(errorCode(conflict), 'EXECUTOR_JOB_STATE_CONFLICT')
})

async function assertInitialQueues(
  client: ExecutorClient,
  jobs: { renderA: JobView; renderB: JobView; browser: JobView; model: JobView },
): Promise<void> {
  const listed = await client.queues()
  assert.equal(listed.status, 200, listed.text)
  const body = listed.body as { status: string; queues: QueueView[] }
  assert.equal(body.status, 'ok')
  assert.deepEqual(
    body.queues.map((entry) => entry.queue),
    ['render', 'browser', 'model'],
  )
  const renderQueue = queueOf(listed.body, 'render')
  assert.deepEqual(
    renderQueue.jobs.map((job) => job.id),
    [jobs.renderA.id, jobs.renderB.id],
  )
  assert.deepEqual(
    renderQueue.jobs.map((job) => job.queueSeq),
    [jobs.renderA.queueSeq, jobs.renderB.queueSeq],
  )
  assert.equal(renderQueue.capacity.maxActive, 1)
  assert.equal(renderQueue.capacity.cpuCores, 4)
  const browserQueue = queueOf(listed.body, 'browser')
  assert.deepEqual(
    browserQueue.jobs.map((job) => job.id),
    [jobs.browser.id],
  )
  assert.equal(browserQueue.capacity.maxActive, 2)
  const modelQueue = queueOf(listed.body, 'model')
  assert.deepEqual(
    modelQueue.jobs.map((job) => job.id),
    [jobs.model.id],
  )
  assert.equal(modelQueue.capacity.gpuSlots, 1)

  const original = await client.get(jobs.renderA.id)
  assert.equal(original.status, 200)
  assert.equal((original.body as { job: JobView }).job.queueSeq, jobs.renderA.queueSeq)
}

test('执行器离线时按原始顺序列出队列，取消排队任务释放资源且保留顺序', async () => {
  const sc = await h.scenario('jm')
  const client = clientFor(sc)
  const renderA = await createdJob(client, { queue: 'render', resources: resourceBody() })
  const browser = await createdJob(client, { queue: 'browser', resources: resourceBody() })
  const model = await createdJob(client, {
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1 }),
  })
  const renderB = await createdJob(client, { queue: 'render', resources: resourceBody() })
  await assertInitialQueues(client, { renderA, renderB, browser, model })

  const renderC = await createdJob(client, { queue: 'render', resources: resourceBody() })
  const renderD = await createdJob(client, { queue: 'render', resources: resourceBody() })
  const queueFull = await client.create({ queue: 'render', resources: resourceBody() })
  assert.equal(queueFull.status, 429)
  assert.equal(errorCode(queueFull), 'EXECUTOR_QUEUE_FULL')

  const cancelled = await client.cancel(renderB.id)
  assert.equal(cancelled.status, 200)
  const cancelledJob = (cancelled.body as { job: JobView }).job
  assert.equal(cancelledJob.status, 'cancelled')
  assert.deepEqual(cancelledJob.reserved, zeroResources)
  const renderE = await createdJob(client, { queue: 'render', resources: resourceBody() })
  const afterCancel = await client.queues()
  assert.deepEqual(
    queueOf(afterCancel.body, 'render').jobs.map((job) => [job.id, job.status]),
    [
      [renderA.id, 'queued'],
      [renderB.id, 'cancelled'],
      [renderC.id, 'queued'],
      [renderD.id, 'queued'],
      [renderE.id, 'queued'],
    ],
  )
  assert.equal((await client.get('exj_missing')).status, 404)
  const invalid = await client.create({
    queue: 'render',
    resources: resourceBody({ cpuCores: -1 }),
  })
  assert.equal(invalid.status, 400)
})
