import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databaseAdminUrl, provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createSyntheticGroup, type ProjectIdentity, type SyntheticGroup } from './projects-http-flow.mts'
import { createGroupProject } from './assets-http-flow.mts'
import { startMp003Simulator, type Mp003Simulator, type SimulatedExecution } from './mp-003-simulator.mts'
import { startWorkerProcess, type WorkerProcess } from './worker-process.mts'
import { taskApiEnv, taskWorkerEnv, type TaskEnvInput } from './tasks-env.mts'
import { closeResources, failWithCleanup, onceCleanup } from './startup-cleanup.mts'

type TaskOutboxView = {
  operation: string
  status: string
  attempts: number
  nextAttemptAt: string | null
  lastErrorCode: string | null
}

export type TaskView = {
  id: string
  intentKey: string
  taskKind: string
  status: string
  approvalStatus: string
  requiresApproval: boolean
  cancelRequested: boolean
  cancelState: string | null
  progress: number
  executionId: string | null
  executionStatus: string | null
  usageId: string | null
  output: Record<string, unknown> | null
  error: { code: string; retryable: boolean } | null
  source: {
    versionId: string
    sha256: string
    byteSize: number
    objectVersion: string
    authorizationState: string
    authorizationExpiresAt: string
  }
  selection: Record<string, unknown>
  outputPolicy: Record<string, unknown>
  retryPolicy: Record<string, unknown>
  attempts: number
  terminalAt: string | null
  outbox: TaskOutboxView[]
}

export type TaskEvent = { seq: number; type: string; payload: Record<string, unknown>; createdAt: string }

type TaskApiBody = { status: string; task: TaskView; replayed?: boolean }

export type TaskScenario = {
  readonly group: SyntheticGroup
  readonly project: ProjectIdentity
}

export type TaskBody = Record<string, unknown> & {
  readonly intentKey: string
  readonly source: Record<string, unknown>
  readonly retryPolicy: Record<string, unknown>
  readonly output: Record<string, unknown>
}

type HarnessContext = {
  readonly simulator: Mp003Simulator
  readonly container: TestPostgres
  readonly space: TestSpace
  running: RunningProcess | undefined
  base: string
  readonly scenarios: Map<string, TaskScenario>
  readonly extraEnv: Readonly<Record<string, string>>
  readonly workers: WorkerProcess[]
}

export type TaskHarness = {
  readonly base: string
  readonly adminUrl: string
  readonly simulator: Mp003Simulator
  readonly space: TestSpace
  scenario(workbench: 'ic' | 'cy' | 'jm'): Promise<TaskScenario>
  createTask(sc: TaskScenario, body: TaskBody): Promise<ApiResponse>
  listTasks(sc: TaskScenario): Promise<ApiResponse>
  getTask(sc: TaskScenario, taskId: string): Promise<ApiResponse>
  postAction(sc: TaskScenario, taskId: string, action: string, body?: unknown): Promise<ApiResponse>
  usage(
    sc: TaskScenario,
    method: 'GET' | 'PUT' | 'POST',
    suffix: string,
    body?: unknown,
  ): Promise<ApiResponse>
  events(sc: TaskScenario, taskId: string, after?: number): Promise<TaskEvent[]>
  output(): string
  restart(): Promise<void>
  startWorker(options?: WorkerStartOptions): Promise<WorkerProcess>
  stopWorker(worker?: WorkerProcess): Promise<void>
  close(): Promise<void>
}

type WorkerStartOptions = {
  readonly env?: Readonly<Record<string, string>>
  readonly readyTimeoutMs?: number
}

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')
let ctx: HarnessContext

export function futureIso(offsetMs = 300_000): string {
  return new Date(Date.now() + offsetMs).toISOString()
}

export function jpegBody(intentKey: string, overrides: Record<string, unknown> = {}): TaskBody {
  return {
    contractVersion: '0.2.0',
    intentKey,
    taskKind: 'clip_frame',
    operation: 'media.frame',
    source: {
      assetId: 'asset-synthetic-1',
      versionId: 'av-synthetic-1',
      sha256: 'a'.repeat(64),
      byteSize: 1024,
      objectVersion: 'source-v1',
      authorizationExpiresAt: futureIso(),
      width: 1920,
      height: 1080,
    },
    selection: {
      strategy: 'timestamp',
      point: { pts: 1500, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
    },
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 85 },
    write: { contentType: 'image/jpeg', maxBytes: 4096 },
    retryPolicy: {
      maxAttempts: 2,
      baseDelayMs: 0,
      maxDelayMs: 0,
      retryOn: ['RATE_LIMITED', 'UNAVAILABLE', 'TIMEOUT'],
    },
    requiresApproval: false,
    ...overrides,
  }
}

export function pngBoxBody(intentKey: string, overrides: Record<string, unknown> = {}): TaskBody {
  return {
    ...jpegBody(intentKey, {
      taskKind: 'node_frame',
      selection: {
        strategy: 'timestamp',
        point: { pts: 4500, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
      },
      output: { format: 'png', sizing: { mode: 'box', maxWidth: 1920, maxHeight: 1080 } },
      write: { contentType: 'image/png', maxBytes: 8192 },
      ...overrides,
    }),
  }
}

export function pngSourceBody(intentKey: string, overrides: Record<string, unknown> = {}): TaskBody {
  return {
    ...jpegBody(intentKey, {
      taskKind: 'narration_tail_frame',
      selection: { strategy: 'tail' },
      output: { format: 'png', sizing: { mode: 'source' } },
      write: { contentType: 'image/png', maxBytes: 8192 },
      ...overrides,
    }),
  }
}

function taskContext(): PermissionContext {
  return {
    client: createApiClient(ctx.base),
    authUrl: ctx.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: ctx.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => ctx.running?.output() ?? '',
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function envInput(): TaskEnvInput {
  return {
    runtimeEnv: ctx.space.runtimeEnv,
    simulatorUrl: ctx.simulator.url,
    // 测试 API 显式启用受控本机沙箱；生产 NODE_ENV 与未配置驱动的 fail-closed 由 render-runtime 测试覆盖。
    extraEnv: { NODE_ENV: 'test', OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local', ...ctx.extraEnv },
  }
}

async function startApi(): Promise<void> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({ ...process.env, ...taskApiEnv(envInput(), port) }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '任务 API',
  })
  ctx.running = started.running
  ctx.base = `http://127.0.0.1:${started.port}`
}

async function scenarioFor(workbench: 'ic' | 'cy' | 'jm'): Promise<TaskScenario> {
  const existing = ctx.scenarios.get(workbench)
  if (existing) return existing
  const context = taskContext()
  const group = await createSyntheticGroup(context, `task-${workbench}`, workbench)
  const project = await createGroupProject(context, group, `任务项目-${workbench}`)
  const created = { group, project }
  ctx.scenarios.set(workbench, created)
  return created
}

function taskPath(sc: TaskScenario): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/tasks`
}

function usagePath(sc: TaskScenario): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/usage`
}

async function usageRequest(
  sc: TaskScenario,
  method: 'GET' | 'PUT' | 'POST',
  suffix: string,
  body?: unknown,
): Promise<ApiResponse> {
  return createApiClient(ctx.base).request(`${usagePath(sc)}${suffix}`, {
    method,
    cookie: sc.group.account.cookie,
    ...(body === undefined ? {} : { body }),
  })
}

export function taskOf(response: ApiResponse, status: number): TaskView {
  assert.equal(response.status, status, `任务响应异常: ${response.text}`)
  const body = response.body as TaskApiBody
  assert.equal(body.status, 'ok')
  return body.task
}

async function createTask(sc: TaskScenario, body: TaskBody): Promise<ApiResponse> {
  return createApiClient(ctx.base).request(taskPath(sc), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body,
  })
}

async function listTasks(sc: TaskScenario): Promise<ApiResponse> {
  return createApiClient(ctx.base).request(taskPath(sc), { cookie: sc.group.account.cookie })
}

async function getTask(sc: TaskScenario, taskId: string): Promise<ApiResponse> {
  return createApiClient(ctx.base).request(`${taskPath(sc)}/${taskId}`, { cookie: sc.group.account.cookie })
}

async function postAction(
  sc: TaskScenario,
  taskId: string,
  action: string,
  body?: unknown,
): Promise<ApiResponse> {
  return createApiClient(ctx.base).request(`${taskPath(sc)}/${taskId}/${action}`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    ...(body === undefined ? {} : { body }),
  })
}

async function startWorker(options: WorkerStartOptions = {}): Promise<WorkerProcess> {
  const worker = await startWorkerProcess({
    env: taskWorkerEnv(envInput(), options.env),
    ...(options.readyTimeoutMs === undefined ? {} : { readyTimeoutMs: options.readyTimeoutMs }),
  })
  ctx.workers.push(worker)
  return worker
}

async function stopWorker(worker?: WorkerProcess): Promise<void> {
  const target = worker ?? ctx.workers.at(-1)
  if (target === undefined) return
  const index = ctx.workers.indexOf(target)
  if (index >= 0) ctx.workers.splice(index, 1)
  await target.stop().catch(() => undefined)
}

async function taskEvents(sc: TaskScenario, taskId: string, after = 0): Promise<TaskEvent[]> {
  const response = await createApiClient(ctx.base).request(
    `${taskPath(sc)}/${taskId}/events?after=${after}`,
    {
      cookie: sc.group.account.cookie,
    },
  )
  assert.equal(response.status, 200, `事件响应异常: ${response.text}`)
  return (response.body as { events: TaskEvent[] }).events
}

export function executionFor(sc: TaskScenario, intentKey: string): SimulatedExecution | undefined {
  return ctx.simulator.lookupByKey(
    {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      ownerNamespace: sc.group.namespace,
    },
    intentKey,
  )
}

export function executionsForKey(intentKey: string): SimulatedExecution[] {
  return [...ctx.simulator.executions.values()].filter((entry) => entry.idempotencyKey === intentKey)
}

export function assertNoGrantLinks(value: unknown, label: string): void {
  const text = JSON.stringify(value)
  assert.ok(!text.includes('http://'), `${label} 不得包含明文链接`)
  assert.ok(!text.includes('https://'), `${label} 不得包含明文链接`)
  assert.ok(!text.includes('media-grants'), `${label} 不得包含授权地址`)
}

async function closeTaskHarness(): Promise<void> {
  const workers = [...ctx.workers].reverse()
  ctx.workers.length = 0
  await closeResources([
    ...workers.map((worker) => () => worker.stop({ timeoutMs: 8000 }).then(() => undefined)),
    () => ctx.running?.stop(),
    () => ctx.container.stop(),
    () => ctx.simulator.close(),
  ])
}

function taskHarnessView(space: TestSpace): TaskHarness {
  return {
    get base() {
      return ctx.base
    },
    get adminUrl() {
      return databaseAdminUrl(ctx.container.adminUrl, ctx.space.database)
    },
    simulator: ctx.simulator,
    space,
    scenario: scenarioFor,
    createTask,
    listTasks,
    getTask,
    postAction,
    usage: usageRequest,
    events: taskEvents,
    output: () => ctx.running?.output() ?? '',
    restart: async () => {
      await ctx.running?.stop()
      await startApi()
    },
    startWorker,
    stopWorker,
    close: onceCleanup(closeTaskHarness),
  }
}

async function bootTaskHarness(options: { extraEnv?: Readonly<Record<string, string>> }): Promise<TestSpace> {
  let simulator: Mp003Simulator | undefined
  let container: TestPostgres | undefined
  try {
    const startedSimulator = await startMp003Simulator()
    simulator = startedSimulator
    const startedContainer = await startTestPostgres()
    container = startedContainer
    const space = await provisionTestSpace({
      adminUrl: startedContainer.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('task'),
    })
    ctx = {
      simulator: startedSimulator,
      container: startedContainer,
      space,
      running: undefined,
      base: '',
      scenarios: new Map(),
      extraEnv: options.extraEnv ?? {},
      workers: [],
    }
    await startApi()
    return space
  } catch (error) {
    return failWithCleanup(error, [
      () => ctx?.running?.stop(),
      () => container?.stop(),
      () => simulator?.close(),
    ])
  }
}

export async function startTaskHarness(
  options: { extraEnv?: Readonly<Record<string, string>> } = {},
): Promise<TaskHarness> {
  const space = await bootTaskHarness(options)
  return taskHarnessView(space)
}
