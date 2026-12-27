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
import {
  freePort,
  startOnFreePort,
  startOnPort,
  type RunningProcess,
} from '../../../../tools/dev/services-harness.mts'
import {
  startAssetsPlatformStub,
  type AssetsPlatformStub,
} from '../../../api/test/support/assets-platform-stub.mts'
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
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export type Cy002WebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  email: string
  password: string
  workspaceId: string
  projectId: string
  close: () => Promise<void>
}

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-002')

function databaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}

function apiEnv(port: number, space: TestSpace, platformUrl: string, webPort: number): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${webPort}`,
    OPTISENSUS_LIBRARY_LEASE_MS: '30000',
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

async function startApi(space: TestSpace, platformUrl: string, webPort: number): Promise<Started> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, space, platformUrl, webPort),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: 'CY-002 业务 API',
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
}

async function startWeb(webPort: number, apiBase: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'CY-002 Web',
  })
  return { process: running, base: `http://127.0.0.1:${webPort}` }
}

async function cleanup(
  web: Started | undefined,
  api: Started | undefined,
  platform: AssetsPlatformStub | undefined,
  container: TestPostgres | undefined,
): Promise<void> {
  await web?.process.stop().catch(() => undefined)
  await api?.process.stop().catch(() => undefined)
  await platform?.close().catch(() => undefined)
  await container?.stop().catch(() => undefined)
}

async function prepareAccountData(
  apiBase: string,
): Promise<{ email: string; workspaceId: string; projectId: string }> {
  const email = 'web-cy-002-owner@example.test'
  const account = await createSessionAccount(apiBase, email, '合成 CY 素材用户')
  const workspaceId = await createWorkspace(apiBase, email, 'CY-002 素材空间')
  await grantEntitlement(apiBase, account.cookie, workspaceId, 'cy')
  const project = await createProject(apiBase, account.cookie, workspaceId, 'cy', 'CY-002 网页素材项目')
  return { email, workspaceId, projectId: project.id }
}

export async function startCy002WebServices(): Promise<Cy002WebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const platform = await startAssetsPlatformStub({
    ...identity,
    environment: 'test',
    publicKey: keyPair.publicKey,
    partSizeBytes: 512,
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
      batch: syntheticBatch('cy002web'),
    })
    const webPort = await freePort()
    api = await startApi(space, platform.url, webPort)
    web = await startWeb(webPort, api.base)
    const account = await prepareAccountData(api.base)
    let closed = false
    return {
      apiBase: api.base,
      webBase: web.base,
      platform,
      email: account.email,
      password: permissionPasswords.changed,
      workspaceId: account.workspaceId,
      projectId: account.projectId,
      close: async () => {
        if (closed) return
        closed = true
        await cleanup(web, api, platform, container)
      },
    }
  } catch (error) {
    await cleanup(web, api, platform, container)
    throw error
  }
}

export async function cy002Screenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}
