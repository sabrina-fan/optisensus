import { bindWebApi } from './platform-admin-web.ts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import {
  provisionTestSpace,
  syntheticBatch,
  type RolePasswords,
  type TestSpace,
} from '../../../../infrastructure/database/src/index.mts'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import {
  freePort,
  startOnFreePort,
  startOnPort,
  type RunningProcess,
} from '../../../../tools/dev/services-harness.mts'
import { startMp003Simulator, type Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import {
  adminToken,
  apiEntry,
  identity,
  privatePem,
  root,
  sessionSecret,
  webDir,
  webEntry,
} from './identity-fixtures.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export type WorkflowWorkbench = 'ic' | 'cy' | 'jm'
const workflowTasks = {
  ic: ['node_frame'],
  cy: ['clip_frame', 'clip_sample'],
  jm: ['narration_tail_frame', 'narration_compose'],
} as const

const WORKFLOW_BENCHES = ['ic', 'cy', 'jm'] as const

const PROJECT_NAMES: Readonly<Record<WorkflowWorkbench, string>> = {
  ic: 'SH-005 画布项目',
  cy: 'SH-005 剪辑项目',
  jm: 'SH-005 分段项目',
}

export type WorkflowWebServices = {
  apiBase: string
  webBase: string
  simulator: Mp003Simulator
  email: string
  password: string
  viewerEmail: string
  workspaceId: string
  projects: Record<WorkflowWorkbench, string>
  namespaces: Record<WorkflowWorkbench, string>
  close: () => Promise<void>
}

const screenshotDir = resolve(root, '.scratch/delivery/evidence/sh-005')

function databaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}

function apiEnv(port: number, space: TestSpace, simulatorUrl: string, webPort: number): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: simulatorUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${webPort}`,
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identity.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identity.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identity.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identity.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identity.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identity.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identity.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
  }
}

function webEnv(port: number, apiBase: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    OPTISENSUS_WEB_HOST: '127.0.0.1',
    OPTISENSUS_WEB_PORT: String(port),
    OPTISENSUS_API_BASE_URL: apiBase,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${port}`,
  }
}

type Started = { process: RunningProcess; base: string }

async function startApi(space: TestSpace, simulatorUrl: string, webPort: number): Promise<Started> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, space, simulatorUrl, webPort),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: 'SH-005 业务 API',
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
}

async function startWeb(webPort: number, apiBase: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'SH-005 Web',
  })
  return { process: running, base: `http://127.0.0.1:${webPort}` }
}

async function cleanup(
  web: Started | undefined,
  api: Started | undefined,
  simulator: Mp003Simulator | undefined,
  container: TestPostgres | undefined,
): Promise<void> {
  await web?.process.stop().catch(() => undefined)
  await api?.process.stop().catch(() => undefined)
  await simulator?.close().catch(() => undefined)
  await container?.stop().catch(() => undefined)
}

async function prepareOwner(apiBase: string): Promise<{
  email: string
  cookie: string
  workspaceId: string
  projects: Record<WorkflowWorkbench, string>
  namespaces: Record<WorkflowWorkbench, string>
}> {
  const email = 'web-sh-005-owner@example.test'
  const account = await createSessionAccount(apiBase, email, 'SH-005 工作流用户')
  const workspaceId = await createWorkspace(apiBase, email, 'SH-005 创研空间')
  const namespaces = {} as Record<WorkflowWorkbench, string>
  const projects = {} as Record<WorkflowWorkbench, string>
  for (const workbench of WORKFLOW_BENCHES) {
    namespaces[workbench] = await grantEntitlement(apiBase, account.cookie, workspaceId, workbench)
  }
  for (const workbench of WORKFLOW_BENCHES) {
    const project = await createProject(
      apiBase,
      account.cookie,
      workspaceId,
      workbench,
      PROJECT_NAMES[workbench],
    )
    projects[workbench] = project.id
    for (const taskKind of workflowTasks[workbench]) {
      await configureWebModelBudget(apiBase, account, {
        workspaceId,
        workbench,
        taskKind,
        operation: 'media.frame',
        model: 'frame-model-v1',
      })
    }
  }
  return { email, cookie: account.cookie, workspaceId, projects, namespaces }
}

async function prepareViewer(
  apiBase: string,
  ownerCookie: string,
  workspaceId: string,
): Promise<{ email: string }> {
  const email = 'web-sh-005-viewer@example.test'
  const viewer = await createSessionAccount(apiBase, email, 'SH-005 只读成员')
  const invitationId = await inviteMember(apiBase, ownerCookie, workspaceId, email, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitationId)
  return { email }
}

export async function startWorkflowWebServices(): Promise<WorkflowWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const simulator = await startMp003Simulator()
  const container = await startTestPostgres()
  let api: Started | undefined
  let web: Started | undefined
  try {
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords,
      batch: syntheticBatch('sh005web'),
    })
    const webPort = await freePort()
    api = await startApi(space, simulator.url, webPort)
    web = await startWeb(webPort, api.base)
    const owner = await prepareOwner(api.base)
    const viewer = await prepareViewer(api.base, owner.cookie, owner.workspaceId)
    let closed = false
    return {
      apiBase: api.base,
      webBase: web.base,
      simulator,
      email: owner.email,
      password: permissionPasswords.changed,
      viewerEmail: viewer.email,
      workspaceId: owner.workspaceId,
      projects: owner.projects,
      namespaces: owner.namespaces,
      close: async () => {
        if (closed) return
        closed = true
        await cleanup(web, api, simulator, container)
      },
    }
  } catch (error) {
    await cleanup(web, api, simulator, container)
    throw error
  }
}

export async function workflowScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}
