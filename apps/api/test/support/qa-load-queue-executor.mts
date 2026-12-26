import { queueReservationPeak } from './qa-load-metrics.mts'
import assert from 'node:assert/strict'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'
import { GIB, sleep } from './qa-load-queue-shared.mts'

type ExecutorResources = {
  cpuCores: number
  memoryBytes: number
  tempDiskBytes: number
  gpuSlots: number
  gpuMemoryBytes: number
}

type ExecutorJobView = {
  id: string
  queue: string
  heavy: boolean
  status: string
  resources: ExecutorResources
  reserved: ExecutorResources
  queueSeq: number
  createdAt: string
  startedAt: string | null
  terminalAt: string | null
  errorCode: string | null
}

type ExecutorQueueView = {
  queue: string
  capacity: ExecutorResources & { maxActive: number; maxQueued: number; heavyMaxActive: number }
  jobs: ExecutorJobView[]
}

const zeroResources: ExecutorResources = {
  cpuCores: 0,
  memoryBytes: 0,
  tempDiskBytes: 0,
  gpuSlots: 0,
  gpuMemoryBytes: 0,
}

function resourceBody(overrides: Partial<ExecutorResources> = {}): ExecutorResources {
  return {
    cpuCores: 1,
    memoryBytes: GIB,
    tempDiskBytes: GIB,
    gpuSlots: 0,
    gpuMemoryBytes: 0,
    ...overrides,
  }
}

function executorClient(env: QaLoadEnvironment) {
  const group = env.groups.ic
  const projectId = env.context.state.scopes.find(
    (scope) => scope.identityKey === 'ic' && scope.workbench === 'ic',
  )?.projectId
  const prefix = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/executor`
  const request = (method: string, path: string, body?: unknown): Promise<ApiResponse> =>
    createApiClient(env.urls.businessApi).request(`${prefix}${path}`, {
      method,
      cookie: group.account.cookie,
      ...(body === undefined ? {} : { body }),
    })
  return {
    create: (body: unknown) => request('POST', '/jobs', body),
    queues: () => request('GET', '/queues'),
    get: (jobId: string) => request('GET', `/jobs/${jobId}`),
    start: (jobId: string) => request('POST', `/jobs/${jobId}/start`),
    complete: (jobId: string) => request('POST', `/jobs/${jobId}/complete`),
    cancel: (jobId: string) => request('POST', `/jobs/${jobId}/cancel`),
  }
}

type ExecutorClient = ReturnType<typeof executorClient>

function errorCodeOf(response: ApiResponse): string {
  return String((response.body as { code?: string }).code)
}

async function createdJob(client: ExecutorClient, body: unknown): Promise<ExecutorJobView> {
  const response = await client.create(body)
  assert.equal(response.status, 201, `创建执行任务失败: ${response.status} ${response.text.slice(0, 300)}`)
  const parsed = response.body as { status: string; job: ExecutorJobView }
  assert.equal(parsed.status, 'ok')
  return parsed.job
}

function jobOf(response: ApiResponse, status = 200): ExecutorJobView {
  assert.equal(response.status, status, `执行任务响应异常: ${response.status} ${response.text.slice(0, 300)}`)
  return (response.body as { job: ExecutorJobView }).job
}

function queueOf(response: ApiResponse, queue: string): ExecutorQueueView {
  assert.equal(response.status, 200, response.text.slice(0, 300))
  const queues = (response.body as { queues: ExecutorQueueView[] }).queues
  const found = queues.find((entry) => entry.queue === queue)
  assert.ok(found, `缺少队列 ${queue}`)
  return found
}

type RenderJobs = {
  client: ExecutorClient
  renderA: ExecutorJobView
  renderB: ExecutorJobView
  renderC: ExecutorJobView
  renderD: ExecutorJobView
  queueFull: ApiResponse
}

async function createRenderJobs(env: QaLoadEnvironment, metrics: LoadMetrics): Promise<RenderJobs> {
  const client = executorClient(env)
  const renderA = await metrics.timed('executor.request', async () =>
    createdJob(client, { queue: 'render', heavy: true, resources: resourceBody() }),
  )
  const renderB = await metrics.timed('executor.request', async () =>
    createdJob(client, { queue: 'render', heavy: true, resources: resourceBody() }),
  )
  const renderC = await createdJob(client, { queue: 'render', resources: resourceBody() })
  const renderD = await createdJob(client, { queue: 'render', resources: resourceBody() })
  const queueFull = await client.create({ queue: 'render', resources: resourceBody() })
  assert.equal(queueFull.status, 429)
  assert.equal(errorCodeOf(queueFull), 'EXECUTOR_QUEUE_FULL')
  return { client, renderA, renderB, renderC, renderD, queueFull }
}

async function startRenderJobs(jobs: RenderJobs): Promise<ApiResponse> {
  const { client, renderA, renderB } = jobs
  const startedA = await client.start(renderA.id)
  assert.equal(jobOf(startedA).status, 'running')
  const limitedB = await client.start(renderB.id)
  assert.equal(limitedB.status, 429)
  assert.equal(errorCodeOf(limitedB), 'EXECUTOR_CAPACITY_LIMITED')
  assert.equal(jobOf(await client.get(renderB.id)).status, 'queued')
  await sleep(400)
  assert.equal(jobOf(await client.get(renderA.id)).status, 'running', '渲染任务不应自动超时')
  assert.equal(jobOf(await client.get(renderB.id)).status, 'queued', '大任务应保持排队等待显式启动')
  return limitedB
}

async function completeRenderJobs(jobs: RenderJobs): Promise<void> {
  const { client, renderA, renderB } = jobs
  const doneA = jobOf(await client.complete(renderA.id))
  assert.equal(doneA.status, 'succeeded')
  assert.deepEqual(doneA.reserved, zeroResources)
  assert.ok(doneA.terminalAt !== null)
  const startedB = await client.start(renderB.id)
  assert.equal(jobOf(startedB).status, 'running')
}

async function cancelRenderJobs(
  jobs: RenderJobs,
): Promise<{ startCancelled: ApiResponse; renderF: ExecutorJobView }> {
  const { client, renderB, renderC, renderD } = jobs
  const cancelledC = await client.cancel(renderC.id)
  assert.equal(jobOf(cancelledC).status, 'cancelled')
  assert.deepEqual(jobOf(cancelledC).reserved, zeroResources)
  const cancelledD = await client.cancel(renderD.id)
  assert.equal(jobOf(cancelledD).status, 'cancelled')
  const startCancelled = await client.start(renderC.id)
  assert.equal(startCancelled.status, 409)
  assert.equal(errorCodeOf(startCancelled), 'EXECUTOR_JOB_STATE_CONFLICT')
  const renderF = await createdJob(client, { queue: 'render', resources: resourceBody() })
  const cancelledB = await client.cancel(renderB.id)
  assert.equal(jobOf(cancelledB).status, 'cancelled')
  assert.deepEqual(jobOf(cancelledB).reserved, zeroResources)
  const cancelledF = await client.cancel(renderF.id)
  assert.equal(jobOf(cancelledF).status, 'cancelled')
  return { startCancelled, renderF }
}

async function runBrowserQueue(client: ExecutorClient): Promise<ApiResponse> {
  const browserA = await createdJob(client, { queue: 'browser', resources: resourceBody() })
  const browserB = await createdJob(client, { queue: 'browser', resources: resourceBody() })
  assert.equal(jobOf(await client.start(browserA.id)).status, 'running')
  assert.equal(jobOf(await client.start(browserB.id)).status, 'running')
  const browserDiskFull = await client.create({
    queue: 'browser',
    resources: resourceBody({ tempDiskBytes: GIB }),
  })
  assert.equal(browserDiskFull.status, 429)
  assert.equal(errorCodeOf(browserDiskFull), 'EXECUTOR_RESOURCE_EXHAUSTED')
  await client.cancel(browserA.id)
  await client.cancel(browserB.id)
  const browserC = await createdJob(client, {
    queue: 'browser',
    resources: resourceBody({ tempDiskBytes: 2 * GIB }),
  })
  const startedC = await client.start(browserC.id)
  assert.equal(jobOf(startedC).status, 'running')
  await client.cancel(browserC.id)
  return browserDiskFull
}

async function runModelQueue(client: ExecutorClient): Promise<ApiResponse> {
  const modelA = await createdJob(client, {
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 6 * GIB }),
  })
  const gpuFull = await client.create({
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 2 * GIB }),
  })
  assert.equal(gpuFull.status, 429)
  assert.equal(errorCodeOf(gpuFull), 'EXECUTOR_RESOURCE_EXHAUSTED')
  const vramTooLarge = await client.create({
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 9 * GIB }),
  })
  assert.equal(vramTooLarge.status, 429)
  assert.equal(errorCodeOf(vramTooLarge), 'EXECUTOR_RESOURCE_EXHAUSTED')
  assert.equal(jobOf(await client.start(modelA.id)).status, 'running')
  await sleep(400)
  assert.equal(jobOf(await client.get(modelA.id)).status, 'running')
  const doneModel = jobOf(await client.complete(modelA.id))
  assert.equal(doneModel.status, 'succeeded')
  assert.deepEqual(doneModel.reserved, zeroResources)
  const modelD = await createdJob(client, {
    queue: 'model',
    resources: resourceBody({ gpuSlots: 1, gpuMemoryBytes: 8 * GIB }),
  })
  assert.equal(jobOf(await client.start(modelD.id)).status, 'running')
  await client.cancel(modelD.id)
  return gpuFull
}

async function assertExecutorClean(client: ExecutorClient): Promise<ExecutorQueueView[]> {
  const listed = await client.queues()
  assert.equal(listed.status, 200, listed.text.slice(0, 300))
  const queues = (listed.body as { queues: ExecutorQueueView[] }).queues
  const activeOrQueued = queues.flatMap((entry) =>
    entry.jobs.filter((job) => job.status === 'running' || job.status === 'queued'),
  )
  assert.equal(activeOrQueued.length, 0, '执行器最终不应有运行或排队任务')
  for (const queue of queues) {
    for (const job of queue.jobs) assert.deepEqual(job.reserved, zeroResources, `任务 ${job.id} 未释放预留`)
  }
  return queues
}

function countsOf(jobs: ExecutorJobView[]): Record<string, number> {
  return jobs.reduce<Record<string, number>>((counts, job) => {
    counts[job.status] = (counts[job.status] ?? 0) + 1
    return counts
  }, {})
}

export async function runExecutorScenario(env: QaLoadEnvironment, metrics: LoadMetrics) {
  const jobs = await createRenderJobs(env, metrics)
  const limitedB = await startRenderJobs(jobs)
  await completeRenderJobs(jobs)
  const { startCancelled, renderF } = await cancelRenderJobs(jobs)
  const browserDiskFull = await runBrowserQueue(jobs.client)
  await runModelQueue(jobs.client)
  const queues = await assertExecutorClean(jobs.client)
  const listed = await jobs.client.queues()
  const renderQueue = queueOf(listed, 'render')
  const browserQueue = queueOf(listed, 'browser')
  const modelQueue = queueOf(listed, 'model')
  return {
    concurrency: [renderQueue, browserQueue, modelQueue].map(({ queue, capacity, jobs }) => {
      const intervals = jobs.map((job) => ({
        ...job.resources,
        status: job.status,
        startedAt: job.startedAt,
        releasedAt: job.terminalAt,
        heavy: job.heavy,
      }))
      return {
        queue,
        maxActive: capacity.maxActive,
        heavyMaxActive: capacity.heavyMaxActive,
        peak: queueReservationPeak(intervals).peakConcurrentActive,
        heavyPeak: queueReservationPeak(intervals.filter((job) => job.heavy)).peakConcurrentActive,
      }
    }),
    renderCapacity: renderQueue.capacity,
    browserCapacity: browserQueue.capacity,
    modelCapacity: modelQueue.capacity,
    renderJobCounts: countsOf(renderQueue.jobs),
    browserJobCounts: countsOf(browserQueue.jobs),
    modelJobCounts: countsOf(modelQueue.jobs),
    noAutoTimeoutWaitMs: 400,
    queueFullCode: errorCodeOf(jobs.queueFull),
    capacityLimitedCode: errorCodeOf(limitedB),
    resourceExhaustedCode: errorCodeOf(browserDiskFull),
    stateConflictCode: errorCodeOf(startCancelled),
    renderIds: {
      a: jobs.renderA.id,
      b: jobs.renderB.id,
      c: jobs.renderC.id,
      d: jobs.renderD.id,
      f: renderF.id,
    },
    jobs: queues.flatMap((entry) =>
      entry.jobs.map((job) => ({
        id: job.id,
        queue: job.queue,
        status: job.status,
        heavy: job.heavy,
        queueSeq: job.queueSeq,
        startedAt: job.startedAt !== null,
        terminalAt: job.terminalAt !== null,
      })),
    ),
  }
}
