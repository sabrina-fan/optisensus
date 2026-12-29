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
import {
  startFrameStudioPlatform,
  type FrameStudioPlatform,
} from '../../../api/test/support/frame-studio-platform.mts'
import { generateSyntheticClip, type SyntheticClip } from '../../../api/test/support/frame-studio-ffmpeg.mts'
import { frameStudioWorkerEnv } from '../../../api/test/support/frame-studio-env.mts'
import { startWorkerProcess, type WorkerProcess } from '../../../api/test/support/worker-process.mts'
import { adminToken, apiEntry, root, sessionSecret, webDir, webEntry } from './identity-fixtures.mts'
import {
  identityConfig as platformIdentity,
  privatePem as platformPrivatePem,
} from '../../../api/test/support/identity-http-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  type ProjectView,
  type SessionAccount,
} from './permissions-web-api.mts'

const STUDIO_MODEL = 'frame-model-studio'
const SERVICE_SCOPE = 'storage.read storage.write media.execute platform.probe'
export const FEE = 'provider_fee_micros'
export const DURATION = 'compute_ms'

export type FrameStudioWebServices = {
  readonly apiBase: string
  readonly webBase: string
  readonly platform: FrameStudioPlatform
  readonly clipA: SyntheticClip
  readonly clipB: SyntheticClip
  readonly account: SessionAccount
  readonly workspaceId: string
  readonly namespace: string
  readonly project: ProjectView
  createProject: (name: string) => Promise<ProjectView>
  api: (
    path: string,
    options?: { method?: string; body?: unknown; cookie?: string },
  ) => Promise<{ status: number; text: string; body: Record<string, unknown> }>
  jobApiPath: (projectId: string) => string
  usageSummary: (projectId: string, taskId?: string) => Promise<Record<string, unknown>>
  startWorker: () => Promise<WorkerProcess>
  stopWorker: (worker: WorkerProcess) => Promise<void>
  close: () => Promise<void>
}

const evidence = process.env.CY_FRAME_EVIDENCE_DIR
const screenshotDir = resolve(root, evidence ?? '.scratch/delivery/evidence/frame-03')

function databaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}

function apiEnv(port: number, space: TestSpace, platformUrl: string, webPort: number): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${webPort}`,
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: platformPrivatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: platformIdentity.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: platformIdentity.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: platformIdentity.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: platformIdentity.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: platformIdentity.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: platformIdentity.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: SERVICE_SCOPE,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    OPTISENSUS_FRAME_PREVIEW_TTL_SECONDS: '2',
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
  platformUrl: string,
  webPort: number,
): Promise<RunningProcess> {
  const api = await startOnPort(port, {
    args: [apiEntry],
    cwd: root,
    env: (apiPort) => apiEnv(apiPort, space, platformUrl, webPort),
    health: (apiPort) => `http://127.0.0.1:${apiPort}/health`,
    label: 'FRAME-03 业务 API',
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
    label: 'FRAME-03 Web',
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
        model: STUDIO_MODEL,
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
      model: STUDIO_MODEL,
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

type ClipBundle = { readonly clipA: SyntheticClip; readonly clipB: SyntheticClip }

async function generateClips(): Promise<ClipBundle> {
  const clipA = await generateSyntheticClip({ fileName: 'studio-synthetic-a.mp4' })
  // 同名新版本：画面首帧为蓝色，与 v1 红色区分，文件摘要不同。
  const clipB = await generateSyntheticClip({
    fileName: 'studio-synthetic-a.mp4',
    colors: [
      '#0000ff',
      '#00ffff',
      '#ff0000',
      '#ffff00',
      '#ff00ff',
      '#00ff00',
      '#ff8000',
      '#8000ff',
      '#00ff80',
      '#ffffff',
      '#808080',
      '#000000',
    ],
  })
  return { clipA, clipB }
}

type StudioResources = {
  clips?: ClipBundle
  additionalClips?: readonly SyntheticClip[]
  platform?: FrameStudioPlatform
  container?: TestPostgres
  api?: RunningProcess
  web?: RunningProcess
  apiBase?: string
  webBase?: string
  account?: SessionAccount
  workspaceId?: string
  namespace?: string
  project?: ProjectView
  space?: TestSpace
  workers?: WorkerProcess[]
}

type StudioReady = {
  clips: ClipBundle
  platform: FrameStudioPlatform
  container: TestPostgres
  api: RunningProcess
  web: RunningProcess
  apiBase: string
  webBase: string
  account: SessionAccount
  workspaceId: string
  namespace: string
  project: ProjectView
  space: TestSpace
  workers: WorkerProcess[]
}

async function startPlatformAndDatabase(
  res: StudioResources,
  clips: ClipBundle,
): Promise<{ space: TestSpace; platform: FrameStudioPlatform }> {
  const clipA = clips.clipA
  const clipB = clips.clipB
  const additionalClips = res.additionalClips ?? []
  const platform = await startFrameStudioPlatform({
    partSizeBytes: 16_384,
    resolveUploadSource: (info) => {
      if (info.sha256 === clipA.sha256) return clipA.path
      if (info.sha256 === clipB.sha256) return clipB.path
      return additionalClips.find((clip) => clip.sha256 === info.sha256)?.path
    },
  })
  res.platform = platform
  const container = await startTestPostgres()
  res.container = container
  const passwords: RolePasswords = createRolePasswords()
  const space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: databaseName(),
    passwords,
    batch: syntheticBatch('frame03web'),
  })
  return { space, platform }
}

async function startApiAndWeb(
  res: StudioResources,
  space: TestSpace,
  platform: FrameStudioPlatform,
): Promise<string> {
  const webPort = await freePort()
  const apiPort = await freePort()
  const api = await startApiOn(apiPort, space, platform.url, webPort)
  res.api = api
  const apiBase = `http://127.0.0.1:${apiPort}`
  res.apiBase = apiBase
  const web = await startWeb(webPort, apiBase)
  res.web = web
  res.webBase = `http://127.0.0.1:${webPort}`
  return apiBase
}

async function startAccountContext(res: StudioResources, apiBase: string): Promise<void> {
  const account = await createSessionAccount(apiBase, 'web-frame-03-owner@example.test', '合成 FRAME-03 用户')
  res.account = account
  const workspaceId = await createWorkspace(apiBase, account.email, 'FRAME-03 取帧空间')
  res.workspaceId = workspaceId
  res.namespace = await grantEntitlement(apiBase, account.cookie, workspaceId, 'cy')
  res.project = await createProject(apiBase, account.cookie, workspaceId, 'cy', 'FRAME-03 Studio 项目')
  await configureBudget(apiBase, account, workspaceId)
}

async function startStudioResources(res: StudioResources, clips: ClipBundle): Promise<void> {
  const { space, platform } = await startPlatformAndDatabase(res, clips)
  res.space = space
  res.workers = []
  const apiBase = await startApiAndWeb(res, space, platform)
  await startAccountContext(res, apiBase)
}

async function settle(action: () => Promise<unknown> | undefined): Promise<void> {
  await action()?.catch(() => undefined)
}

async function stopWorkers(workers: WorkerProcess[] | undefined): Promise<void> {
  for (const worker of workers ?? []) await settle(() => worker.stop({ timeoutMs: 8000 }))
}

async function stopStudioResources(res: StudioResources): Promise<void> {
  await stopWorkers(res.workers)
  await settle(() => res.web?.stop())
  await settle(() => res.api?.stop())
  await settle(() => res.platform?.close())
  for (const clip of res.additionalClips ?? []) await settle(() => clip.cleanup())
  await settle(() => res.clips?.clipB.cleanup())
  await settle(() => res.clips?.clipA.cleanup())
  await settle(() => res.container?.stop())
}

async function launchStudioWorker(ready: StudioReady): Promise<WorkerProcess> {
  const worker = await startWorkerProcess({
    env: frameStudioWorkerEnv({
      runtimeEnv: ready.space.runtimeEnv,
      platformUrl: ready.platform.url,
      extraEnv: { OPTISENSUS_SERVICE_JWT_SCOPE: SERVICE_SCOPE },
    }),
  })
  ready.workers.push(worker)
  return worker
}

async function stopStudioWorker(ready: StudioReady, worker: WorkerProcess): Promise<void> {
  const index = ready.workers.indexOf(worker)
  if (index >= 0) ready.workers.splice(index, 1)
  await worker.stop({ timeoutMs: 8000 }).catch(() => undefined)
}

function createServices(ready: StudioReady): FrameStudioWebServices {
  const account = ready.account
  const workspaceId = ready.workspaceId
  const apiCall = createApiClient(ready.apiBase)
  return {
    apiBase: ready.apiBase,
    webBase: ready.webBase,
    platform: ready.platform,
    clipA: ready.clips.clipA,
    clipB: ready.clips.clipB,
    account,
    workspaceId,
    namespace: ready.namespace,
    project: ready.project,
    createProject: async (name) => createProject(ready.apiBase, account.cookie, workspaceId, 'cy', name),
    api: apiCall,
    jobApiPath: (projectId) =>
      `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/frame-jobs`,
    usageSummary: async (projectId, taskId) => {
      const query = taskId === undefined ? '' : `?taskId=${encodeURIComponent(taskId)}`
      const response = await apiCall(
        `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/usage/summary${query}`,
        { cookie: account.cookie },
      )
      if (response.status !== 200) throw new Error(`账本读取失败: ${response.text}`)
      return response.body
    },
    startWorker: () => launchStudioWorker(ready),
    stopWorker: (worker) => stopStudioWorker(ready, worker),
    close: () => stopStudioResources(ready),
  }
}

export type FrameStudioWebServicesOptions = {
  readonly additionalClips?: readonly SyntheticClip[]
}

export async function startFrameStudioWebServices(
  options: FrameStudioWebServicesOptions = {},
): Promise<FrameStudioWebServices> {
  const res: StudioResources = { additionalClips: options.additionalClips ?? [] }
  try {
    const clips = await generateClips()
    res.clips = clips
    await startStudioResources(res, clips)
    return createServices(res as StudioReady)
  } catch (error) {
    await stopStudioResources(res)
    throw error
  }
}

export async function studioScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

export function studioPagePath(workspaceId: string, projectId: string): string {
  return `/workbench/cy/projects/${encodeURIComponent(projectId)}/frame-jobs?workspaceId=${encodeURIComponent(workspaceId)}&studio=1`
}
