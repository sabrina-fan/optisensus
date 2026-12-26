import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databaseAdminUrl, provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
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
  platformAdminIdentityConfig,
  platformAdminPrivatePem,
  platformAdminPublicKey,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import { startMp005Simulator, type Mp005Simulator } from './mp-005-simulator.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { startCombinedProxy } from './remake-http-proxy.mts'
import {
  acceptInvitation,
  createActiveAccount,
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

export type ModelScenario = { readonly group: SyntheticGroup }

export type ModelHarness = {
  readonly base: string
  readonly simulator: Mp005Simulator
  readonly space: TestSpace
  readonly platform: AssetsPlatformStub | undefined
  readonly adminUrl: string
  newScenario(workbench?: 'ic' | 'cy' | 'jm'): Promise<ModelScenario>
  createProject(sc: ModelScenario, name?: string): Promise<ProjectIdentity>
  addViewer(sc: ModelScenario): Promise<ActiveAccount>
  addMember(sc: ModelScenario): Promise<ActiveAccount>
  output(): string
  setEnv(updates: Record<string, string | undefined>): void
  restart(): Promise<void>
  request(path: string, options?: RequestOptions): Promise<ApiResponse>
  api(sc: ModelScenario, suffix: string, options?: RequestOptions): Promise<ApiResponse>
  close(): Promise<void>
}

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

function modelsPath(sc: ModelScenario, suffix = ''): string {
  const { workspaceId, workbench } = sc.group
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/models${suffix}`
}

function projectModelsPath(sc: ModelScenario, projectId: string, suffix = ''): string {
  const { workspaceId, workbench } = sc.group
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects/${projectId}/models${suffix}`
}

type ExtraEnv = Record<string, string | undefined>

function extraEnvOf(extraEnv: ExtraEnv): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(extraEnv)) {
    if (value !== undefined) result[key] = value
  }
  return result
}

function apiEnv(
  space: TestSpace,
  port: number,
  platformUrl: string,
  extraEnv: ExtraEnv = {},
): NodeJS.ProcessEnv {
  const env = space.runtimeEnv
  const inherited: Record<string, string | undefined> = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('OPTISENSUS_AGENT_EVALUATION_')),
  )
  return {
    ...inherited,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL!,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL!,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL!,
    OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL!,
    OPTISENSUS_CANVAS_DATABASE_URL: env.OPTISENSUS_CANVAS_DATABASE_URL!,
    OPTISENSUS_WORKFLOWS_DATABASE_URL: env.OPTISENSUS_WORKFLOWS_DATABASE_URL!,
    OPTISENSUS_OBSERVABILITY_DATABASE_URL: env.OPTISENSUS_OBSERVABILITY_DATABASE_URL!,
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
    OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: platformAdminPrivatePem,
    OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID: platformAdminIdentityConfig.keyId,
    OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: platformAdminIdentityConfig.clientId,
    OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID: identityConfig.tenantId,
    OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: platformAdminIdentityConfig.scope,
    ...extraEnvOf(extraEnv),
  }
}

async function openHarnessPostgres(): Promise<TestPostgres> {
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

type HarnessResources = {
  readonly simulator: Mp005Simulator
  readonly container: TestPostgres
  readonly space: TestSpace
  readonly platform: AssetsPlatformStub | undefined
  readonly proxy: { readonly url: string; close: () => Promise<void> } | undefined
  readonly platformBaseUrl: string
  readonly adminUrl: string
  readonly extraEnv: ExtraEnv
  readonly outputs: string[]
  running: RunningProcess | undefined
  base: string
}

function outputOf(resources: HarnessResources): string {
  return [...resources.outputs, resources.running?.output() ?? ''].join('\n')
}

async function startApi(
  space: TestSpace,
  platformBaseUrl: string,
  extraEnv: ExtraEnv,
): Promise<{ running: RunningProcess; base: string }> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(space, port, platformBaseUrl, extraEnv),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '模型 API',
  })
  return { running: started.running, base: `http://127.0.0.1:${started.port}` }
}

function harnessContext(resources: HarnessResources): PermissionContext {
  return {
    client: {
      request: (path, options) => createApiClient(resources.base).request(path, options),
      sessionFrom: (response, name) => createApiClient(resources.base).sessionFrom(response, name),
    },
    authUrl: resources.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: resources.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => outputOf(resources),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

async function createModelScenario(
  context: PermissionContext,
  index: number,
  workbench: 'ic' | 'cy' | 'jm',
): Promise<ModelScenario> {
  const label = `models-${index}-${workbench}`
  return { group: await createSyntheticGroup(context, label, workbench) }
}

async function addScenarioAccount(
  context: PermissionContext,
  sc: ModelScenario,
  role: 'viewer' | 'member',
): Promise<ActiveAccount> {
  const email = `models-${role}-${randomUUID().slice(0, 8)}@example.test`
  const account = await createActiveAccount(context, email, role === 'viewer' ? '模型只读成员' : '模型成员')
  const invitationId = await inviteMember(context, sc.group.account.cookie, sc.group.workspaceId, email, role)
  await acceptInvitation(context, account.cookie, invitationId)
  return account
}

async function closeHarnessResources(
  proxy: HarnessResources['proxy'],
  platform: HarnessResources['platform'],
  container: TestPostgres | undefined,
  simulator: Mp005Simulator,
): Promise<void> {
  await proxy?.close().catch(() => undefined)
  await platform?.close().catch(() => undefined)
  await container?.stop().catch(() => undefined)
  await simulator.close().catch(() => undefined)
}

async function bootHarnessResources(
  options: { platform?: boolean; extraEnv?: ExtraEnv } = {},
): Promise<HarnessResources> {
  const simulator = await startMp005Simulator({
    clientId: identityConfig.clientId,
    tenantId: identityConfig.tenantId,
    environment: 'test',
    keyId: identityConfig.keyId,
    issuer: identityConfig.issuer,
    audience: identityConfig.audience,
    publicKey,
    baseScope: identityConfig.scope,
    adminClientId: platformAdminIdentityConfig.clientId,
    adminKeyId: platformAdminIdentityConfig.keyId,
    adminPublicKey: platformAdminPublicKey,
    catalogClientId: identityConfig.clientId,
  })
  let platform: AssetsPlatformStub | undefined
  let proxy: { readonly url: string; close: () => Promise<void> } | undefined
  let container: TestPostgres | undefined
  try {
    if (options.platform === true) {
      platform = await startAssetsPlatformStub({
        ...identityConfig,
        environment: 'test',
        publicKey,
      })
      proxy = await startCombinedProxy((pathname) =>
        pathname.startsWith('/v1/models') ? simulator.url : platform!.url,
      )
    }
    container = await openHarnessPostgres()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('models'),
    })
    const platformBaseUrl = proxy?.url ?? simulator.url
    const started = await startApi(space, platformBaseUrl, options.extraEnv ?? {})
    return {
      simulator,
      container,
      space,
      platform,
      proxy,
      platformBaseUrl,
      adminUrl: databaseAdminUrl(container.adminUrl, space.database),
      extraEnv: { ...options.extraEnv },
      outputs: [],
      running: started.running,
      base: started.base,
    }
  } catch (error) {
    await closeHarnessResources(proxy, platform, container, simulator)
    throw error
  }
}

function harnessFrom(resources: HarnessResources): ModelHarness {
  const context = harnessContext(resources)
  let scenarioIndex = 0
  const client = () => createApiClient(resources.base)
  return {
    get base() {
      return resources.base
    },
    simulator: resources.simulator,
    space: resources.space,
    platform: resources.platform,
    adminUrl: resources.adminUrl,
    newScenario: (workbench = 'ic') => createModelScenario(context, ++scenarioIndex, workbench),
    createProject: (sc, name = '模型测试项目') => createNamedProject(context, sc.group, name),
    addViewer: (sc) => addScenarioAccount(context, sc, 'viewer'),
    addMember: (sc) => addScenarioAccount(context, sc, 'member'),
    output: () => outputOf(resources),
    setEnv(updates) {
      Object.assign(resources.extraEnv, updates)
    },
    async restart() {
      const previous = resources.running
      if (previous !== undefined) {
        const text = previous.output()
        if (text.length > 0) resources.outputs.push(text)
        await previous.stop()
        resources.running = undefined
      }
      const started = await startApi(resources.space, resources.platformBaseUrl, resources.extraEnv)
      resources.running = started.running
      resources.base = started.base
    },
    request: (path, options) => client().request(path, options),
    api: (sc, suffix, options = {}) =>
      client().request(modelsPath(sc, suffix), {
        cookie: sc.group.account.cookie,
        ...options,
      }),
    async close() {
      await resources.running?.stop().catch(() => undefined)
      await resources.proxy?.close().catch(() => undefined)
      await resources.platform?.close().catch(() => undefined)
      await resources.container.stop().catch(() => undefined)
      await resources.simulator.close().catch(() => undefined)
    },
  }
}

export async function startModelHarness(
  options: { extraEnv?: ExtraEnv; platform?: boolean } = {},
): Promise<ModelHarness> {
  return harnessFrom(await bootHarnessResources(options))
}

export { modelsPath, projectModelsPath }
