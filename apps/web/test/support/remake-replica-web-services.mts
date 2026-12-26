import { createPublicKey, randomUUID } from 'node:crypto'
import { startAssetsPlatformStub } from '../../../api/test/support/assets-platform-stub.mts'
import { startLocalTlsGrantProxy } from '../../../api/test/support/local-tls-grant-proxy.mts'
import { startMp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { startMp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import {
  provisionTestSpace,
  syntheticBatch,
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
  adminToken,
  apiEntry,
  identity,
  keyPair,
  privatePem,
  publicPem,
  root,
  sessionSecret,
  webDir,
  webEntry,
} from './identity-fixtures.mts'

export type ReplicaWebServices = {
  readonly apiBase: string
  readonly webBase: string
  readonly proxyUrl: string
  readonly assetsUrl: string
  readonly modelSimulator: Awaited<ReturnType<typeof startMp005Simulator>>
  readonly close: () => Promise<void>
}

function isModelPath(pathname: string): boolean {
  return (
    pathname.startsWith('/v1/models/') ||
    pathname.startsWith('/v1/speech/') ||
    pathname.startsWith('/v1/storage/assets/av_sim_')
  )
}

function apiEnv(
  port: number,
  space: TestSpace,
  proxyUrl: string,
  caCertPath: string,
  webPort: number,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'production',
    NODE_EXTRA_CA_CERTS: caCertPath,
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: proxyUrl,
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
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: identity.environment ?? 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identity.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identity.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identity.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
  }
}

async function startSimulators() {
  const simulator = await startMp003Simulator()
  const modelSimulator = await startMp005Simulator({
    clientId: identity.clientId,
    tenantId: identity.tenantId,
    environment: identity.environment ?? 'test',
    keyId: identity.keyId,
    issuer: identity.issuer,
    audience: identity.audience,
    publicKey: keyPair.publicKey,
    baseScope: identity.scope,
  })
  const assets = await startAssetsPlatformStub({
    ...identity,
    publicKey: createPublicKey(publicPem),
    partSizeBytes: 4096,
    readGrantTtlSeconds: 60,
    readGrantScheme: 'http',
    cors: true,
  })
  const proxy = await startLocalTlsGrantProxy(
    (pathname) =>
      pathname.startsWith('/v2/') || pathname.startsWith('/v3/')
        ? simulator.url
        : isModelPath(pathname)
          ? modelSimulator.url
          : assets.url,
    assets.url,
  )
  return { simulator, modelSimulator, assets, proxy }
}

async function cleanupAll(items: {
  webRun?: RunningProcess | undefined
  apiRun?: RunningProcess | undefined
  proxy: { close: () => Promise<void> }
  container: { stop: () => Promise<void> }
  assets: { close: () => Promise<void> }
  modelSimulator: { close: () => Promise<void> }
  simulator: { close: () => Promise<void> }
}) {
  await items.webRun?.stop().catch(() => undefined)
  await items.apiRun?.stop().catch(() => undefined)
  await items.proxy.close().catch(() => undefined)
  await items.container.stop().catch(() => undefined)
  await items.assets.close().catch(() => undefined)
  await items.modelSimulator.close().catch(() => undefined)
  await items.simulator.close().catch(() => undefined)
}

export async function startReplicaWebServices(): Promise<ReplicaWebServices> {
  const sims = await startSimulators()
  const overrideAdminUrl = process.env.OPTISENSUS_TEST_POSTGRES_ADMIN_URL
  const container: Pick<TestPostgres, 'adminUrl' | 'stop'> = overrideAdminUrl
    ? { adminUrl: overrideAdminUrl, stop: async () => undefined }
    : await startTestPostgres()
  const space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    passwords: createRolePasswords(),
    batch: syntheticBatch('rmpweb'),
  })
  const webPort = await freePort()
  let apiRun: RunningProcess | undefined
  let webRun: RunningProcess | undefined
  try {
    const startedApi = await startOnFreePort({
      args: [apiEntry],
      cwd: root,
      env: (port) => apiEnv(port, space, sims.proxy.proxyUrl, sims.proxy.caCertPath, webPort),
      health: (port) => `http://127.0.0.1:${port}/health`,
      label: 'IC-015-B Web API',
    })
    apiRun = startedApi.running
    const apiBase = `http://127.0.0.1:${startedApi.port}`
    webRun = await startOnPort(webPort, {
      args: [webEntry],
      cwd: webDir,
      env: (port) => ({
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        OPTISENSUS_WEB_HOST: '127.0.0.1',
        OPTISENSUS_WEB_PORT: String(port),
        OPTISENSUS_API_BASE_URL: apiBase,
        OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${port}`,
      }),
      health: (port) => `http://127.0.0.1:${port}/api/health`,
      label: 'IC-015-B Web',
    })
    return {
      apiBase,
      webBase: `http://127.0.0.1:${webPort}`,
      proxyUrl: sims.proxy.proxyUrl,
      assetsUrl: sims.assets.url,
      modelSimulator: sims.modelSimulator,
      close: () => cleanupAll({ webRun, apiRun, ...sims, container }),
    }
  } catch (error) {
    await cleanupAll({ webRun, apiRun, ...sims, container })
    throw error
  }
}
