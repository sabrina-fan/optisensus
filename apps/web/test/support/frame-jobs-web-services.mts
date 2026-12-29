import { budgetEntitlementId } from './model-budget-web-api.mts'
import { bindWebApi } from './platform-admin-web.ts'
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
import { freePort, startOnPort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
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
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  type ProjectView,
  type SessionAccount,
} from './permissions-web-api.mts'

const FRAME_MODEL = 'frame-model-v1'
export const FEE = 'provider_fee_micros'
export const DURATION = 'compute_ms'

type VersionedProjectView = ProjectView & { version: number }

export type FrameWebServices = {
  readonly apiBase: string
  readonly webBase: string
  readonly simulator: Mp003Simulator
  readonly account: SessionAccount
  readonly workspaceId: string
  readonly namespace: string
  readonly project: ProjectView
  restartApi: () => Promise<void>
  createProject: (name: string) => Promise<ProjectView>
  renameProject: (projectId: string, name: string) => Promise<VersionedProjectView>
  api: (
    path: string,
    options?: { method?: string; body?: unknown; cookie?: string },
  ) => Promise<{ status: number; text: string; body: Record<string, unknown> }>
  usageSummary: (taskId?: string) => Promise<Record<string, unknown>>
  close: () => Promise<void>
}

const evidence = process.env.CY_FRAME_EVIDENCE_DIR
const screenshotDir = resolve(root, evidence ?? '.scratch/delivery/evidence/frame-04')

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

async function startApiOn(
  port: number,
  space: TestSpace,
  simulatorUrl: string,
  webPort: number,
): Promise<RunningProcess> {
  const api = await startOnPort(port, {
    args: [apiEntry],
    cwd: root,
    env: (apiPort) => apiEnv(apiPort, space, simulatorUrl, webPort),
    health: (apiPort) => `http://127.0.0.1:${apiPort}/health`,
    label: 'FRAME-04 业务 API',
  })
  bindWebApi(port, api.child)
  return api
}

async function startWeb(port: number, apiBase: string): Promise<RunningProcess> {
  return startOnPort(port, {
    args: [webEntry],
    cwd: webDir,
    env: (webPort) => webEnv(webPort, apiBase),
    health: (webPort) => `http://127.0.0.1:${webPort}/api/health`,
    label: 'FRAME-04 Web',
  })
}

async function configureBudget(apiBase: string, account: SessionAccount, workspaceId: string): Promise<void> {
  const base = `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/usage`
  const entitlementId = await budgetEntitlementId(apiBase, account.cookie, workspaceId, 'cy')
  for (const [unit, limitAmount] of [
    [FEE, 1_000_000],
    [DURATION, 1_000_000],
  ] as const) {
    const response = await permissionApiRequest(apiBase, `${base}/budgets`, {
      method: 'PUT',
      cookie: account.cookie,
      body: {
        entitlementId,
        userId: account.userId,
        model: FRAME_MODEL,
        unit,
        limitAmount,
        ...(unit === FEE && { limitAmountCny: { currency: 'CNY', amount: '1.000000' } }),
      },
    })
    if (response.status !== 200) throw new Error(`预算配置失败: ${response.status} ${response.text}`)
  }
  const rule = await permissionApiRequest(apiBase, `${base}/pricing-rules`, {
    method: 'POST',
    cookie: account.cookie,
    body: {
      entitlementId,
      taskKind: 'clip_frame',
      model: FRAME_MODEL,
      terms: [
        {
          unit: FEE,
          estimateAmount: 300,
          estimateAmountCny: { currency: 'CNY', amount: '0.000300' },
          multiplierNumerator: 1,
          multiplierDenominator: 1,
        },
        { unit: DURATION, estimateAmount: 1000, multiplierNumerator: 1, multiplierDenominator: 1 },
      ],
    },
  })
  if (rule.status !== 201) throw new Error(`定价规则配置失败: ${rule.status} ${rule.text}`)
}

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // 非 JSON 响应按空对象处理。
  }
  return {}
}

function createApiClient(apiBase: string) {
  return async (
    path: string,
    options: { method?: string; body?: unknown; cookie?: string } = {},
  ): Promise<{ status: number; text: string; body: Record<string, unknown> }> => {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (options.cookie !== undefined) headers.Cookie = options.cookie
    const response = await fetch(`${apiBase}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    })
    const text = await response.text()
    return { status: response.status, text, body: parseJsonObject(text) }
  }
}

type Prepared = {
  readonly services: FrameWebServices
  readonly web: RunningProcess
  readonly apiPort: number
}

type SeededResources = {
  readonly account: SessionAccount
  readonly workspaceId: string
  readonly namespace: string
  readonly project: ProjectView
}

async function seedResources(apiBase: string): Promise<SeededResources> {
  const account = await createSessionAccount(apiBase, 'web-frame-04-owner@example.test', '合成 FRAME-04 用户')
  const workspaceId = await createWorkspace(apiBase, account.email, 'FRAME-04 取帧空间')
  const namespace = await grantEntitlement(apiBase, account.cookie, workspaceId, 'cy')
  const project = await createProject(apiBase, account.cookie, workspaceId, 'cy', 'FRAME-04 主项目')
  await configureBudget(apiBase, account, workspaceId)
  return { account, workspaceId, namespace, project }
}

async function prepare(
  simulator: Mp003Simulator,
  container: TestPostgres,
  space: TestSpace,
): Promise<Prepared> {
  const webPort = await freePort()
  const apiPort = await freePort()
  let api = await startApiOn(apiPort, space, simulator.url, webPort)
  const apiBase = `http://127.0.0.1:${apiPort}`
  const web = await startWeb(webPort, apiBase)
  const webBase = `http://127.0.0.1:${webPort}`
  try {
    const { account, workspaceId, namespace, project } = await seedResources(apiBase)
    const apiCall = createApiClient(apiBase)
    const services: FrameWebServices = {
      apiBase,
      webBase,
      simulator,
      account,
      workspaceId,
      namespace,
      project,
      restartApi: async () => {
        await api.stop()
        api = await startApiOn(apiPort, space, simulator.url, webPort)
      },
      createProject: async (name) => createProject(apiBase, account.cookie, workspaceId, 'cy', name),
      renameProject: async (projectId, name) => {
        const renamed = await apiCall(
          `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}`,
          { method: 'PATCH', cookie: account.cookie, body: { name } },
        )
        if (renamed.status !== 200) throw new Error(`重命名项目失败: ${renamed.text}`)
        return renamed.body.project as unknown as VersionedProjectView
      },
      api: apiCall,
      usageSummary: async (taskId) => {
        const query = taskId === undefined ? '' : `?taskId=${encodeURIComponent(taskId)}`
        const response = await apiCall(
          `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/usage/summary${query}`,
          { cookie: account.cookie },
        )
        if (response.status !== 200) throw new Error(`账本读取失败: ${response.text}`)
        return response.body
      },
      close: async () => {
        await web.stop().catch(() => undefined)
        await api.stop().catch(() => undefined)
        await simulator.close().catch(() => undefined)
        await container.stop().catch(() => undefined)
      },
    }
    return { services, web, apiPort }
  } catch (error) {
    await web.stop().catch(() => undefined)
    await api.stop().catch(() => undefined)
    throw error
  }
}

export async function startFrameWebServices(): Promise<FrameWebServices> {
  const simulator = await startMp003Simulator()
  const container = await startTestPostgres()
  try {
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords,
      batch: syntheticBatch('frame04'),
    })
    const prepared = await prepare(simulator, container, space)
    return prepared.services
  } catch (error) {
    await container.stop().catch(() => undefined)
    await simulator.close().catch(() => undefined)
    throw error
  }
}

export async function frameJobsScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

export function frameJobsPagePath(workspaceId: string, projectId: string): string {
  return `/workbench/cy/projects/${encodeURIComponent(projectId)}/frame-jobs?workspaceId=${encodeURIComponent(workspaceId)}`
}
