import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import { startTestPostgres } from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { createApiClient } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
  type FlowContext,
} from './identity-http-fixtures.mts'
import { chromiumPathForTests } from './hypit-fixtures.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import { startMp005Simulator, type Mp005Simulator } from './mp-005-simulator.mts'
import { startPlatformGateway, type PlatformGateway } from './platform-gateway.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type BookStudioApiHarness = {
  readonly ctx: FlowContext
  readonly platform: AssetsPlatformStub
  readonly simulator: Mp005Simulator
  readonly gateway: PlatformGateway
  readonly space: TestSpace
  restart(): Promise<FlowContext>
  stop(): Promise<void>
}

type StartedApi = { running: RunningProcess; base: string }

export type BookStudioHarnessOptions = {
  apiEnv?: Record<string, string>
}

function serviceEnv(platformUrl: string): Record<string, string> {
  return {
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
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
    OPTISENSUS_RENDER_FFMPEG: process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg',
    OPTISENSUS_RENDER_FFPROBE: process.env.OPTISENSUS_RENDER_FFPROBE ?? 'ffprobe',
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
  }
}

function apiEnv(port: number, env: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...env,
    // 测试 API 显式启用受控本机沙箱；生产 NODE_ENV 与未配置驱动的 fail-closed 由 render-runtime 测试覆盖。
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
  }
}

async function startBookStudioApi(
  env: Record<string, string>,
  platformUrl: string,
  extra: Record<string, string> = {},
): Promise<StartedApi> {
  const merged = { ...env, ...serviceEnv(platformUrl), ...extra }
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, merged),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '图书工作室 API',
  })
  return { running: started.running, base: `http://127.0.0.1:${started.port}` }
}

function contextFor(base: string, space: TestSpace, running: RunningProcess): FlowContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function seedHarnessProfiles(simulator: Mp005Simulator): void {
  seedLProfile(simulator, 'book-studio-harness', {
    profileKey: 'transcription-default',
    modelId: 'synthetic-transcription-v1',
    purpose: 'speech.transcribe',
    capabilities: ['speech.transcribe'],
    parameters: {},
  })
}

export async function startBookStudioApiHarness(
  options: BookStudioHarnessOptions = {},
): Promise<BookStudioApiHarness> {
  const platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: 512,
  })
  const simulator = await startMp005Simulator({
    clientId: identityConfig.clientId,
    tenantId: identityConfig.tenantId,
    environment: 'test',
    keyId: identityConfig.keyId,
    issuer: identityConfig.issuer,
    audience: identityConfig.audience,
    publicKey,
    baseScope: identityConfig.scope,
  })
  seedHarnessProfiles(simulator)
  const gateway = await startPlatformGateway({
    routes: [
      { prefix: '/v1/models/', target: simulator.url },
      { prefix: '/v1/speech/', target: simulator.url },
    ],
    fallback: platform.url,
  })
  const container = await startTestPostgres()
  const passwords: RolePasswords = createRolePasswords()
  const space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch('bookstudio'),
  })
  const apiExtra = options.apiEnv ?? {}
  let started = await startBookStudioApi(space.runtimeEnv, gateway.url, apiExtra)
  return {
    ctx: contextFor(started.base, space, started.running),
    platform,
    simulator,
    gateway,
    space,
    async restart() {
      await started.running.stop()
      started = await startBookStudioApi(space.runtimeEnv, gateway.url, apiExtra)
      return contextFor(started.base, space, started.running)
    },
    async stop() {
      await started.running.stop().catch(() => undefined)
      await gateway.close().catch(() => undefined)
      await simulator.close().catch(() => undefined)
      await container.stop().catch(() => undefined)
      await platform.close().catch(() => undefined)
    },
  }
}
