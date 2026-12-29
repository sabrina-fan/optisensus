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
import { startMp005Simulator, type Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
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
  acceptInvitation,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
} from './permissions-web-api.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'

export type AssistantWebServices = {
  apiBase: string
  webBase: string
  simulator: Mp005Simulator
  email: string
  memberEmail: string
  password: string
  ownerCookie: string
  ownerUserId: string
  memberCookie: string
  workspaceId: string
  namespace: string
  apiOutput: () => string
  close: () => Promise<void>
}

const screenshotDir = resolve(root, process.env.IC010_EVIDENCE_DIR ?? '.scratch/delivery/evidence/ic-010')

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
    label: 'IC-010 业务 API',
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
}

async function startWeb(webPort: number, apiBase: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'IC-010 Web',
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

const assistantProfiles = [
  {
    profileKey: 'assistant-canvas',
    modelId: 'vendor-l-canvas-update-v1',
  },
  {
    profileKey: 'assistant-forbidden',
    modelId: 'vendor-l-canvas-update-forbidden-v1',
  },
  {
    profileKey: 'assistant-layout',
    modelId: 'vendor-l-canvas-arrange-v1',
  },
] as const

async function prepareAccounts(
  apiBase: string,
  simulator: Mp005Simulator,
): Promise<{
  email: string
  cookie: string
  userId: string
  workspaceId: string
  namespace: string
  memberEmail: string
  memberCookie: string
}> {
  const email = 'web-ic-010-owner@example.test'
  const account = await createSessionAccount(apiBase, email, 'IC-010 所有者')
  const workspaceId = await createWorkspace(apiBase, email, 'IC-010 合成空间')
  const namespace = await grantEntitlement(apiBase, account.cookie, workspaceId, 'ic')
  for (const profile of assistantProfiles) {
    seedLProfile(simulator, namespace, profile)
    await configureWebModelBudget(apiBase, account, {
      workspaceId,
      workbench: 'ic',
      model: profile.modelId,
      operation: 'text.generate',
    })
  }
  const memberEmail = 'web-ic-010-viewer@example.test'
  const member = await createSessionAccount(apiBase, memberEmail, 'IC-010 只读成员')
  const invitationId = await inviteMember(apiBase, account.cookie, workspaceId, memberEmail, 'viewer')
  await acceptInvitation(apiBase, member.cookie, invitationId)
  return {
    email,
    cookie: account.cookie,
    userId: account.userId,
    workspaceId,
    namespace,
    memberEmail,
    memberCookie: member.cookie,
  }
}

export async function startAssistantWebServices(): Promise<AssistantWebServices> {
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
      batch: syntheticBatch('ic010web'),
    })
    const webPort = await freePort()
    api = await startApi(space, simulator.url, webPort)
    web = await startWeb(webPort, api.base)
    const owner = await prepareAccounts(api.base, simulator)
    let closed = false
    const apiProcess = api.process
    return {
      apiBase: api.base,
      webBase: web.base,
      simulator,
      email: owner.email,
      memberEmail: owner.memberEmail,
      password: permissionPasswords.changed,
      ownerCookie: owner.cookie,
      ownerUserId: owner.userId,
      memberCookie: owner.memberCookie,
      workspaceId: owner.workspaceId,
      namespace: owner.namespace,
      apiOutput: () => apiProcess.output(),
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

export async function assistantScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}
