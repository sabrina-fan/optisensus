import { bindWebApi } from './platform-admin-web.ts'
import assert from 'node:assert/strict'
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
import { seedLProfiles } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { startMp005Simulator, type Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import {
  adminToken,
  apiEntry,
  identity,
  keyPair,
  privatePem,
  root,
  sessionSecret,
  webDir,
  webEntry,
} from './identity-fixtures.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

type ImageWorkflowTemplateFixture = {
  templateId: string
  templateVersion: number
  snapshotHash: string
  name: string
}

type ImageWorkflowCanvasFixture = {
  canvasId: string
  canvasName: string
  nodeId: string
}

export type ImageWorkflowWebServices = {
  apiBase: string
  webBase: string
  simulator: Mp005Simulator
  email: string
  password: string
  viewerEmail: string
  workspaceId: string
  projectId: string
  namespace: string
  syncTemplate: ImageWorkflowTemplateFixture
  asyncTemplate: ImageWorkflowTemplateFixture
  syncCanvas: ImageWorkflowCanvasFixture
  asyncCanvas: ImageWorkflowCanvasFixture
  missingConfigCanvas: ImageWorkflowCanvasFixture
  close: () => Promise<void>
}

const screenshotDir = process.env.IC006_SCREENSHOT_DIR ?? resolve(root, '.scratch/delivery/evidence/ic-006')

function databaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}

function workbenchPath(workspaceId: string, suffix: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic${suffix}`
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
    label: 'IC-006 图片工作流 API',
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
}

async function startWeb(webPort: number, apiBase: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'IC-006 图片工作流 Web',
  })
  return { process: running, base: `http://127.0.0.1:${webPort}` }
}

async function cleanup(
  web: Started | undefined,
  api: Started | undefined,
  simulator: Mp005Simulator | undefined,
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
  projectId: string
  namespace: string
}> {
  const email = 'web-ic-006-owner@example.test'
  const account = await createSessionAccount(apiBase, email, 'IC-006 图片工作流用户')
  const workspaceId = await createWorkspace(apiBase, email, 'IC-006 创研空间')
  const namespace = await grantEntitlement(apiBase, account.cookie, workspaceId, 'ic')
  const project = await createProject(apiBase, account.cookie, workspaceId, 'ic', 'IC-006 图片工作流项目')
  for (const model of ['vendor-l-image-v1', 'vendor-l-image-async-v1']) {
    await configureWebModelBudget(apiBase, account, {
      workspaceId,
      workbench: 'ic',
      operation: 'media.generate',
      model,
    })
  }
  return { email, cookie: account.cookie, workspaceId, projectId: project.id, namespace }
}

async function prepareViewer(
  apiBase: string,
  ownerCookie: string,
  workspaceId: string,
): Promise<{ email: string }> {
  const email = 'web-ic-006-viewer@example.test'
  const viewer = await createSessionAccount(apiBase, email, 'IC-006 只读成员')
  const invitationId = await inviteMember(apiBase, ownerCookie, workspaceId, email, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitationId)
  return { email }
}

const templateSnapshot = {
  schema: 'optisensus.image-workflow/v1',
  variables: [
    { key: 'subject', label: '主题', required: true },
    { key: 'style', label: '风格', required: false, defaultValue: '水彩' },
  ],
  promptTemplate: '{{style}}风格的{{subject}}',
}

async function createWorkflowTemplate(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  name: string,
): Promise<ImageWorkflowTemplateFixture> {
  const created = await permissionApiRequest(apiBase, workbenchPath(workspaceId, '/templates'), {
    method: 'POST',
    cookie,
    body: { kind: 'workflow', name, snapshot: templateSnapshot },
  })
  assert.equal(created.status, 201, created.text)
  const template = created.body.template as {
    templateId: string
    version: number
    snapshotHash: string
  }
  return {
    templateId: template.templateId,
    templateVersion: template.version,
    snapshotHash: template.snapshotHash,
    name,
  }
}

function canvasDocument(config?: Record<string, unknown>) {
  const metadata = config === undefined ? {} : { imageWorkflowConfig: config }
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    showImageInfo: false,
    nodes: [
      {
        id: 'config-node',
        type: 'config',
        title: '图片工作流配置',
        position: { x: 10, y: 20 },
        width: 260,
        height: 160,
        metadata,
      },
    ],
    edges: [],
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: false, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

async function createWorkflowCanvas(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  name: string,
  config?: Record<string, unknown>,
): Promise<ImageWorkflowCanvasFixture> {
  const created = await permissionApiRequest(apiBase, workbenchPath(workspaceId, '/canvases'), {
    method: 'POST',
    cookie,
    body: { name, document: canvasDocument(config) },
  })
  assert.equal(created.status, 201, created.text)
  const canvas = created.body.canvas as { id: string }
  return { canvasId: canvas.id, canvasName: name, nodeId: 'config-node' }
}

async function prepareFixtures(
  apiBase: string,
  cookie: string,
  workspaceId: string,
): Promise<{
  syncTemplate: ImageWorkflowTemplateFixture
  asyncTemplate: ImageWorkflowTemplateFixture
  syncCanvas: ImageWorkflowCanvasFixture
  asyncCanvas: ImageWorkflowCanvasFixture
  missingConfigCanvas: ImageWorkflowCanvasFixture
}> {
  const syncTemplate = await createWorkflowTemplate(apiBase, cookie, workspaceId, 'IC-006 同步图片模板')
  const asyncTemplate = await createWorkflowTemplate(apiBase, cookie, workspaceId, 'IC-006 异步图片模板')
  const syncCanvas = await createWorkflowCanvas(apiBase, cookie, workspaceId, 'IC-006 同步画布', {
    profileKey: 'image-default',
    kind: 'image',
    parameters: {},
    aspectRatio: '1:1',
  })
  const asyncCanvas = await createWorkflowCanvas(apiBase, cookie, workspaceId, 'IC-006 异步画布', {
    profileKey: 'image-async',
    kind: 'image',
    parameters: {},
    aspectRatio: '9:16',
  })
  const missingConfigCanvas = await createWorkflowCanvas(apiBase, cookie, workspaceId, 'IC-006 缺配置画布')
  return { syncTemplate, asyncTemplate, syncCanvas, asyncCanvas, missingConfigCanvas }
}

export async function startImageWorkflowWebServices(): Promise<ImageWorkflowWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const simulator = await startMp005Simulator({
    clientId: identity.clientId,
    tenantId: identity.tenantId,
    environment: identity.environment ?? 'test',
    keyId: identity.keyId,
    issuer: identity.issuer,
    audience: identity.audience,
    publicKey: keyPair.publicKey,
    baseScope: identity.scope,
  })
  const container = await startTestPostgres()
  let api: Started | undefined
  let web: Started | undefined
  try {
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords,
      batch: syntheticBatch('ic006web'),
    })
    const webPort = await freePort()
    api = await startApi(space, simulator.url, webPort)
    web = await startWeb(webPort, api.base)
    const owner = await prepareOwner(api.base)
    seedLProfiles(simulator, owner.namespace)
    const fixtures = await prepareFixtures(api.base, owner.cookie, owner.workspaceId)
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
      projectId: owner.projectId,
      namespace: owner.namespace,
      ...fixtures,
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

export async function imageWorkflowScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}
