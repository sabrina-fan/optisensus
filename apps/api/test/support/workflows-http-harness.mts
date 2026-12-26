import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { createApiClient, type ApiResponse, type RequestOptions } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import { startMp003Simulator, type Mp003Simulator, type SimulatedExecution } from './mp-003-simulator.mts'
import {
  acceptInvitation,
  createActiveAccount,
  grantEntitlement,
  inviteMember,
  type ActiveAccount,
  type PermissionContext,
} from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import { createGroupProject } from './assets-http-flow.mts'

type WorkflowDefinitionView = {
  kind: string
  inputs: { name: string; type: string }[]
  steps: {
    id: string
    title: string
    type: string
    action: string
    dependsOn: string[]
    requires: string[]
  }[]
}

export type WorkflowView = {
  workflowId: string
  name: string
  kind: string
  workbench: string
  latestVersion: number
  definition: WorkflowDefinitionView
  definitionHash: string
  createdAt: string
  updatedAt: string
}

export type WorkflowSampleView = {
  workbench: string
  kind: string
  label: string
  title: string
  description: string
  name: string
  definition: WorkflowDefinitionView
  inputs: Record<string, unknown>
}

type StepAttemptView = {
  attempt: number
  taskId: string | null
  status: string
  taskStatus?: string
  output?: unknown
  error?: unknown
  startedAt: string
  completedAt: string | null
}

export type WorkflowStepView = {
  stepId: string
  title: string
  type: string
  action: string
  dependsOn: string[]
  requires: string[]
  status: string
  attempt: number
  taskId: string | null
  taskStatus: string | null
  output: unknown
  error: unknown
  decision: { decision: string; decidedBy: string; decidedAt: string } | null
  attempts: StepAttemptView[]
  startedAt: string | null
  completedAt: string | null
}

export type WorkflowRunView = {
  runId: string
  workflowId: string
  workflowVersion: number
  name: string
  kind: string
  workbench: string
  status: string
  inputs: Record<string, unknown>
  progress: {
    total: number
    succeeded: number
    running: number
    waitingConfirmation: number
    pending: number
    failed: number
  }
  steps: WorkflowStepView[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

type TaskSummary = {
  id: string
  intentKey: string
  taskKind: string
  status: string
}

export type WorkflowScenario = {
  readonly group: SyntheticGroup
  readonly project: ProjectIdentity
}

type HarnessContext = {
  readonly simulator: Mp003Simulator
  readonly container: TestPostgres
  readonly space: TestSpace
  running: RunningProcess | undefined
  base: string
  readonly scenarios: Map<string, WorkflowScenario>
}

export type WorkflowHarness = {
  readonly base: string
  readonly simulator: Mp003Simulator
  readonly space: TestSpace
  scenario(workbench: 'ic' | 'cy' | 'jm'): Promise<WorkflowScenario>
  newScenario(workbench: 'ic' | 'cy' | 'jm'): Promise<WorkflowScenario>
  createProject(sc: WorkflowScenario, name: string): Promise<ProjectIdentity>
  createWorkbenchProject(
    sc: WorkflowScenario,
    workbench: 'ic' | 'cy' | 'jm',
    name: string,
  ): Promise<ProjectIdentity>
  addViewer(sc: WorkflowScenario): Promise<ActiveAccount>
  request(path: string, options?: RequestOptions): Promise<ApiResponse>
  api(sc: WorkflowScenario, suffix: string, options?: RequestOptions): Promise<ApiResponse>
  samples(sc: WorkflowScenario): Promise<ApiResponse>
  createWorkflow(sc: WorkflowScenario, body: unknown): Promise<ApiResponse>
  listWorkflows(sc: WorkflowScenario): Promise<ApiResponse>
  getWorkflow(sc: WorkflowScenario, workflowId: string): Promise<ApiResponse>
  updateWorkflow(sc: WorkflowScenario, workflowId: string, body: unknown): Promise<ApiResponse>
  createRun(sc: WorkflowScenario, workflowId: string, inputs: unknown): Promise<ApiResponse>
  listRuns(sc: WorkflowScenario): Promise<ApiResponse>
  getRun(sc: WorkflowScenario, runId: string): Promise<ApiResponse>
  advance(sc: WorkflowScenario, runId: string): Promise<ApiResponse>
  resume(sc: WorkflowScenario, runId: string): Promise<ApiResponse>
  decide(sc: WorkflowScenario, runId: string, stepId: string, body: unknown): Promise<ApiResponse>
  listTasks(sc: WorkflowScenario): Promise<TaskSummary[]>
  execution(sc: WorkflowScenario, intentKey: string): SimulatedExecution | undefined
  restart(): Promise<void>
  close(): Promise<void>
}

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')
let ctx: HarnessContext

export function workflowPath(sc: WorkflowScenario, suffix = ''): string {
  const base = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/workflows`
  return `${base}${suffix}`
}

function tasksPath(sc: WorkflowScenario): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/tasks`
}

export function bodyAt<T>(response: ApiResponse, status: number): T {
  assert.equal(response.status, status, `响应异常: ${response.text}`)
  return response.body as T
}

export function sampleOf(response: ApiResponse): WorkflowSampleView {
  const body = bodyAt<{ status: string; sample: WorkflowSampleView }>(response, 200)
  assert.equal(body.status, 'ok')
  return body.sample
}

export function workflowOf(response: ApiResponse, status = 200): WorkflowView {
  const body = bodyAt<{ status: string; workflow: WorkflowView }>(response, status)
  assert.equal(body.status, 'ok')
  return body.workflow
}

export function runOf(response: ApiResponse, status = 200): WorkflowRunView {
  const body = bodyAt<{ status: string; run: WorkflowRunView }>(response, status)
  assert.equal(body.status, 'ok')
  return body.run
}

export function runListOf(response: ApiResponse): WorkflowRunView[] {
  const body = bodyAt<{ status: string; runs: WorkflowRunView[] }>(response, 200)
  assert.equal(body.status, 'ok')
  return body.runs
}

export function workflowListOf(response: ApiResponse): Record<string, unknown>[] {
  const body = bodyAt<{ status: string; workflows: Record<string, unknown>[] }>(response, 200)
  assert.equal(body.status, 'ok')
  return body.workflows
}

export function stepOf(run: WorkflowRunView, stepId: string): WorkflowStepView {
  const step = run.steps.find((item) => item.stepId === stepId)
  assert.ok(step, `运行 ${run.runId} 缺少步骤 ${stepId}`)
  return step
}

function harnessContext(): PermissionContext {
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

function apiEnv(env: Record<string, string>, port: number): Record<string, string> {
  return {
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: ctx.simulator.url,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL!,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL!,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL!,
    OPTISENSUS_WORKFLOWS_DATABASE_URL: env.OPTISENSUS_WORKFLOWS_DATABASE_URL!,
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
  }
}

async function startApi(): Promise<void> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({ ...process.env, ...apiEnv(ctx.space.runtimeEnv, port) }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '工作流 API',
  })
  ctx.running = started.running
  ctx.base = `http://127.0.0.1:${started.port}`
}

async function buildScenario(workbench: 'ic' | 'cy' | 'jm', label: string): Promise<WorkflowScenario> {
  const context = harnessContext()
  const group = await createSyntheticGroup(context, label, workbench)
  const project = await createGroupProject(context, group, `工作流项目-${label}`)
  return { group, project }
}

async function scenarioFor(workbench: 'ic' | 'cy' | 'jm'): Promise<WorkflowScenario> {
  const existing = ctx.scenarios.get(workbench)
  if (existing) return existing
  const created = await buildScenario(workbench, `workflow-${workbench}`)
  ctx.scenarios.set(workbench, created)
  return created
}

async function newScenario(workbench: 'ic' | 'cy' | 'jm'): Promise<WorkflowScenario> {
  return buildScenario(workbench, `wf-${workbench}-${randomUUID().slice(0, 8)}`)
}

async function request(path: string, options: RequestOptions = {}): Promise<ApiResponse> {
  return createApiClient(ctx.base).request(path, options)
}

async function api(sc: WorkflowScenario, suffix: string, options: RequestOptions = {}): Promise<ApiResponse> {
  return request(workflowPath(sc, suffix), { cookie: sc.group.account.cookie, ...options })
}

async function listTasks(sc: WorkflowScenario): Promise<TaskSummary[]> {
  const response = await request(tasksPath(sc), { cookie: sc.group.account.cookie })
  const body = bodyAt<{ status: string; tasks: TaskSummary[] }>(response, 200)
  assert.equal(body.status, 'ok')
  return body.tasks
}

async function createWorkbenchProject(
  sc: WorkflowScenario,
  workbench: 'ic' | 'cy' | 'jm',
  name: string,
): Promise<ProjectIdentity> {
  const context = harnessContext()
  await grantEntitlement(context, sc.group.account.cookie, sc.group.workspaceId, workbench)
  return createNamedProject(context, { ...sc.group, workbench }, name)
}

async function addViewer(sc: WorkflowScenario): Promise<ActiveAccount> {
  const context = harnessContext()
  const email = `wf-viewer-${randomUUID().slice(0, 8)}@example.test`
  const account = await createActiveAccount(context, email, 'SH005 只读成员')
  const invitationId = await inviteMember(
    context,
    sc.group.account.cookie,
    sc.group.workspaceId,
    email,
    'viewer',
  )
  await acceptInvitation(context, account.cookie, invitationId)
  return account
}

type HarnessResources = {
  simulator: Mp003Simulator
  container: TestPostgres
  running: RunningProcess | undefined
}

async function stopHarnessResources(resources: HarnessResources): Promise<void> {
  await resources.running?.stop().catch(() => undefined)
  await resources.container.stop().catch(() => undefined)
  await resources.simulator.close().catch(() => undefined)
}

function executionFor(
  simulator: Mp003Simulator,
  sc: WorkflowScenario,
  intentKey: string,
): SimulatedExecution | undefined {
  return simulator.lookupByKey(
    {
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      ownerNamespace: sc.group.namespace,
    },
    intentKey,
  )
}

export async function startWorkflowHarness(): Promise<WorkflowHarness> {
  const simulator = await startMp003Simulator()
  const container = await startTestPostgres()
  let space: TestSpace
  try {
    space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('workflow'),
    })
    ctx = { simulator, container, space, running: undefined, base: '', scenarios: new Map() }
    await startApi()
  } catch (error) {
    await stopHarnessResources({ simulator, container, running: ctx?.running })
    throw error
  }
  return {
    get base() {
      return ctx.base
    },
    simulator,
    space,
    scenario: scenarioFor,
    newScenario,
    createProject: (sc, name) => createGroupProject(harnessContext(), sc.group, name),
    createWorkbenchProject,
    addViewer,
    request,
    api,
    samples: (sc) => api(sc, '/samples'),
    createWorkflow: (sc, body) => api(sc, '', { method: 'POST', body }),
    listWorkflows: (sc) => api(sc, ''),
    getWorkflow: (sc, workflowId) => api(sc, `/${workflowId}`),
    updateWorkflow: (sc, workflowId, body) => api(sc, `/${workflowId}/versions`, { method: 'POST', body }),
    createRun: (sc, workflowId, inputs) =>
      api(sc, `/${workflowId}/runs`, { method: 'POST', body: { inputs } }),
    listRuns: (sc) => api(sc, '/runs'),
    getRun: (sc, runId) => api(sc, `/runs/${runId}`),
    advance: (sc, runId) => api(sc, `/runs/${runId}/advance`, { method: 'POST' }),
    resume: (sc, runId) => api(sc, `/runs/${runId}/resume`, { method: 'POST' }),
    decide: (sc, runId, stepId, body) =>
      api(sc, `/runs/${runId}/steps/${stepId}/decision`, { method: 'POST', body }),
    listTasks,
    execution: (sc, intentKey) => executionFor(simulator, sc, intentKey),
    restart: async () => {
      await ctx.running?.stop()
      await startApi()
    },
    close: () => stopHarnessResources({ simulator, container, running: ctx?.running }),
  }
}
