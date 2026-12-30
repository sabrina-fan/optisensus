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
import { createNamedProject, createSyntheticGroup, type ProjectIdentity } from './projects-http-flow.mts'
import { createGroupProject } from './assets-http-flow.mts'
import { closeResources, failWithCleanup, onceCleanup } from './startup-cleanup.mts'
import type {
  TaskSummary,
  WorkflowHarness,
  WorkflowRunView,
  WorkflowSampleView,
  WorkflowScenario,
  WorkflowStepView,
  WorkflowView,
} from './workflows-http-types.mts'

export type {
  WorkflowHarness,
  WorkflowRunView,
  WorkflowSampleView,
  WorkflowScenario,
  WorkflowStepView,
  WorkflowView,
} from './workflows-http-types.mts'

type HarnessContext = {
  readonly simulator: Mp003Simulator
  readonly container: TestPostgres
  readonly space: TestSpace
  running: RunningProcess | undefined
  base: string
  readonly scenarios: Map<string, WorkflowScenario>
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
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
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

async function addParticipant(sc: WorkflowScenario, role: 'member' | 'viewer'): Promise<ActiveAccount> {
  const context = harnessContext()
  const email = `wf-${role}-${randomUUID().slice(0, 8)}@example.test`
  const account = await createActiveAccount(context, email, 'SH005 项目成员')
  const invitationId = await inviteMember(context, sc.group.account.cookie, sc.group.workspaceId, email, role)
  await acceptInvitation(context, account.cookie, invitationId)
  return account
}

type HarnessResources = {
  simulator: Mp003Simulator
  container: TestPostgres
  running: RunningProcess | undefined
}

async function stopHarnessResources(resources: HarnessResources): Promise<void> {
  await closeResources([
    () => resources.running?.stop(),
    () => resources.container.stop(),
    () => resources.simulator.close(),
  ])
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

function workflowHarnessView(
  simulator: Mp003Simulator,
  container: TestPostgres,
  space: TestSpace,
): WorkflowHarness {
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
    addViewer: (sc) => addParticipant(sc, 'viewer'),
    addMember: (sc) => addParticipant(sc, 'member'),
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
    close: onceCleanup(() => stopHarnessResources({ simulator, container, running: ctx.running })),
  }
}

export async function startWorkflowHarness(): Promise<WorkflowHarness> {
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
      batch: syntheticBatch('workflow'),
    })
    ctx = {
      simulator: startedSimulator,
      container: startedContainer,
      space,
      running: undefined,
      base: '',
      scenarios: new Map(),
    }
    await startApi()
    return workflowHarnessView(startedSimulator, startedContainer, space)
  } catch (error) {
    return failWithCleanup(error, [
      () => ctx?.running?.stop(),
      () => container?.stop(),
      () => simulator?.close(),
    ])
  }
}
