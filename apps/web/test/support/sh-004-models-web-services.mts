import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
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
import {
  adminToken,
  apiEntry,
  identity,
  keyPair,
  platformAdminIdentity,
  platformAdminKeyPair,
  platformAdminPrivatePem,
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
import { bindWebApi, ensurePlatformAdminSession } from './platform-admin-web.ts'

export type ModelWorkbench = 'ic' | 'cy'
const MODEL_BENCHES = ['ic', 'cy'] as const

export type ModelWebServices = {
  apiBase: string
  webBase: string
  simulator: Mp005Simulator
  adminCookie: string
  email: string
  memberEmail: string
  ownerCookie: string
  ownerUserId: string
  memberCookie: string
  memberUserId: string
  password: string
  workspaceId: string
  projects: Record<ModelWorkbench, string>
  namespaces: Record<ModelWorkbench, string>
  apiOutput: () => string
  close: () => Promise<void>
}

const screenshotDir = resolve(root, '.scratch/delivery/evidence/sh-004')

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
    OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: platformAdminPrivatePem,
    OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID: platformAdminIdentity.keyId,
    OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: platformAdminIdentity.clientId,
    OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT: identity.environment ?? 'test',
    OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID: identity.tenantId,
    OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: platformAdminIdentity.scope,
  }
}

async function openWebPostgres(): Promise<TestPostgres> {
  const override = process.env.OPTISENSUS_TEST_ADMIN_URL
  if (override !== undefined && override.length > 0) {
    const parsed = new URL(override)
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost' && parsed.hostname !== '::1') {
      throw new Error('OPTISENSUS_TEST_ADMIN_URL 仅允许本机回环地址')
    }
    return {
      adminUrl: override,
      host: parsed.hostname,
      port: Number(parsed.port || 5432),
      project: 'temp-loopback-pg',
      containerName: 'temp-loopback-pg',
      stop: async () => undefined,
    }
  }
  return startTestPostgres()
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

async function startApi(
  space: TestSpace,
  simulatorUrl: string,
  webPort: number,
  textModelId?: string,
): Promise<Started> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({ ...apiEnv(port, space, simulatorUrl, webPort), OPTISENSUS_TEXT_MODEL_ID: textModelId }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: 'SH-004 业务 API',
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
}

async function startWeb(webPort: number, apiBase: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'SH-004 Web',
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

function seedWorkbenchCredentials(
  simulator: Mp005Simulator,
  namespaces: Record<ModelWorkbench, string>,
): void {
  simulator.seedCredential(namespaces.ic, {
    alias: 'vendor-a',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-vendor-a',
  })
  simulator.seedCredential(namespaces.ic, {
    alias: 'vendor-b',
    provider: 'mock',
    mode: 'mock',
    secret: 'synthetic-secret-vendor-b',
  })
  simulator.seedCredential(namespaces.cy, {
    alias: 'vendor-cy',
    provider: 'http',
    mode: 'encrypted',
    secret: 'synthetic-secret-vendor-cy',
  })
}

async function prepareAccounts(
  apiBase: string,
  simulator: Mp005Simulator,
): Promise<{
  email: string
  cookie: string
  userId: string
  workspaceId: string
  projects: Record<ModelWorkbench, string>
  namespaces: Record<ModelWorkbench, string>
  memberEmail: string
  memberCookie: string
  memberUserId: string
}> {
  const email = 'web-sh-004-owner@example.test'
  const account = await createSessionAccount(apiBase, email, 'SH-004 管理员')
  const workspaceId = await createWorkspace(apiBase, email, 'SH-004 模型空间')
  const namespaces = {} as Record<ModelWorkbench, string>
  const projects = {} as Record<ModelWorkbench, string>
  for (const workbench of MODEL_BENCHES) {
    namespaces[workbench] = await grantEntitlement(apiBase, account.cookie, workspaceId, workbench)
  }
  for (const workbench of MODEL_BENCHES) {
    const project = await createProject(
      apiBase,
      account.cookie,
      workspaceId,
      workbench,
      workbench === 'ic' ? 'SH-004 画布项目' : 'SH-004 剪辑项目',
    )
    projects[workbench] = project.id
  }
  seedWorkbenchCredentials(simulator, namespaces)
  const memberEmail = 'web-sh-004-member@example.test'
  const member = await createSessionAccount(apiBase, memberEmail, 'SH-004 普通成员')
  const invitationId = await inviteMember(apiBase, account.cookie, workspaceId, memberEmail, 'member')
  await acceptInvitation(apiBase, member.cookie, invitationId)
  return {
    email,
    cookie: account.cookie,
    userId: account.userId,
    workspaceId,
    projects,
    namespaces,
    memberEmail,
    memberCookie: member.cookie,
    memberUserId: member.userId,
  }
}

async function startModelSimulator() {
  await mkdir(screenshotDir, { recursive: true })
  return startMp005Simulator({
    clientId: identity.clientId,
    tenantId: identity.tenantId,
    environment: identity.environment ?? 'test',
    keyId: identity.keyId,
    issuer: identity.issuer,
    audience: identity.audience,
    publicKey: keyPair.publicKey,
    baseScope: identity.scope,
    adminClientId: platformAdminIdentity.clientId,
    adminKeyId: platformAdminIdentity.keyId,
    adminPublicKey: platformAdminKeyPair.publicKey,
    catalogClientId: identity.clientId,
  })
}

export async function startModelWebServices(textModelId?: string): Promise<ModelWebServices> {
  const simulator = await startModelSimulator()
  const container = await openWebPostgres()
  let api: Started | undefined
  let web: Started | undefined
  try {
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords,
      batch: syntheticBatch('sh004web'),
    })
    const webPort = await freePort()
    api = await startApi(space, simulator.url, webPort, textModelId)
    web = await startWeb(webPort, api.base)
    const admin = await ensurePlatformAdminSession(api.base)
    const owner = await prepareAccounts(api.base, simulator)
    let closed = false
    const apiProcess = api.process
    return {
      apiBase: api.base,
      webBase: web.base,
      simulator,
      adminCookie: admin.cookie,
      email: owner.email,
      memberEmail: owner.memberEmail,
      ownerCookie: owner.cookie,
      ownerUserId: owner.userId,
      memberCookie: owner.memberCookie,
      memberUserId: owner.memberUserId,
      password: permissionPasswords.changed,
      workspaceId: owner.workspaceId,
      projects: owner.projects,
      namespaces: owner.namespaces,
      apiOutput: () => apiProcess.output(),
      close: async () => {
        if (closed) return
        closed = true
        simulator.setAdminExtra(undefined)
        await cleanup(web, api, simulator, container)
      },
    }
  } catch (error) {
    await cleanup(web, api, simulator, container)
    throw error
  }
}
