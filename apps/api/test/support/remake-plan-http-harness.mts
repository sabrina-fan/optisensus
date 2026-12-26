import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { resolveTools } from '../../src/render/engine-support.ts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { assetsPath, createGroupProject, uploadNewAsset, type UploadedAsset } from './assets-http-flow.mts'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import { seedLProfiles } from './mp-005-l-fixtures.mts'
import { startMp005Simulator, type Mp005Simulator } from './mp-005-simulator.mts'
import { seedCredential } from './mp-005-test-support.mts'
import { startMp003Simulator, type Mp003Simulator } from './mp-003-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createSyntheticGroup } from './projects-http-flow.mts'
import type { RemakeScenario } from './remake-http-harness-types.mts'
import { startLocalTlsGrantProxy, type LocalTlsGrantProxy } from './local-tls-grant-proxy.mts'
import { generateSyntheticMultiShotMp4 } from './remake-plan-media-fixtures.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type RemakePlanHarness = {
  readonly base: string
  readonly simulator: Mp003Simulator
  readonly modelSimulator: Mp005Simulator
  readonly platform: AssetsPlatformStub
  readonly space: TestSpace
  readonly context: () => PermissionContext
  readonly scenario: (label: string, workbench?: 'ic' | 'cy' | 'jm') => Promise<RemakeScenario>
  readonly uploadMedia: (
    sc: RemakeScenario,
    input: {
      fileName: string
      contentType: string
      bytes: Buffer
      category: 'video' | 'image'
      purpose?: string
      assetId?: string
    },
  ) => Promise<UploadedAsset>
  readonly replaceCurrentVersion: (
    sc: RemakeScenario,
    assetId: string,
    candidateSha256: string,
  ) => Promise<ApiResponse>
  readonly refReq: (
    sc: RemakeScenario,
    suffix: string,
    options?: {
      method?: string
      cookie?: string
      body?: unknown
      workbench?: 'ic' | 'cy' | 'jm'
      projectId?: string
    },
  ) => Promise<ApiResponse>
  readonly planReq: (
    sc: RemakeScenario,
    suffix: string,
    options?: {
      method?: string
      cookie?: string
      body?: unknown
      workbench?: 'ic' | 'cy' | 'jm'
      projectId?: string
    },
  ) => Promise<ApiResponse>
  readonly seedSpeechProfiles: (ns: string) => void
  readonly seedOcrProfiles: (ns: string) => void
  readonly fetchGrant: (url: string) => Promise<Buffer>
  readonly restart: (extraEnv?: Record<string, string>) => Promise<void>
  readonly close: () => Promise<void>
}

export function syntheticMultiShotBytes(): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-rmp-src-'))
  try {
    const out = join(dir, 'multi.mp4')
    generateSyntheticMultiShotMp4(resolveTools(undefined).ffmpegPath, out)
    return readFileSync(out)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function syntheticReplacementPngBytes(): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'optisensus-rmp-png-'))
  try {
    const out = join(dir, 'rep.png')
    execFileSync(
      resolveTools(undefined).ffmpegPath,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=#ee22cc:s=320x180:d=0.1',
        '-frames:v',
        '1',
        out,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000 },
    )
    return readFileSync(out)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function assertNoPlanLeaks(value: unknown, label = '响应'): void {
  const text =
    typeof value === 'object' && value !== null && 'text' in value
      ? String((value as { text: unknown }).text)
      : JSON.stringify(value)
  for (const needle of [
    '"ownerNamespace"',
    '"owner_namespace"',
    '"objectKey"',
    '"object_key"',
    'media-grants',
    '/v1/cos/',
    '/Users/',
    '/var/folders/',
    '/private/tmp/',
  ]) {
    if (text.includes(needle)) throw new Error(`${label} 不得泄露 ${needle}: ${text.slice(0, 400)}`)
  }
}

function isModelPath(pathname: string): boolean {
  return (
    pathname.startsWith('/v1/models/') ||
    pathname.startsWith('/v1/speech/') ||
    pathname.startsWith('/v1/storage/assets/av_sim_')
  )
}

function buildApiEnv(
  space: TestSpace,
  proxyUrl: string,
  port: number,
  extraEnv: Record<string, string> = {},
): Record<string, string> {
  const env = space.runtimeEnv
  return {
    ...env,
    // 测试夹具显式使用受控本机沙箱；生产 NODE_ENV 的 fail-closed 由 render-runtime 测试覆盖。
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: proxyUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL!,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL!,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL!,
    OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL!,
    OPTISENSUS_CANVAS_DATABASE_URL: env.OPTISENSUS_CANVAS_DATABASE_URL!,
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
    ...extraEnv,
  }
}

async function startSimulators() {
  const simulator = await startMp003Simulator()
  const modelSimulator = await startMp005Simulator({
    clientId: identityConfig.clientId,
    tenantId: identityConfig.tenantId,
    environment: 'test',
    keyId: identityConfig.keyId,
    issuer: identityConfig.issuer,
    audience: identityConfig.audience,
    publicKey,
    baseScope: identityConfig.scope,
  })
  const platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: 4096,
    readGrantTtlSeconds: 60,
    readGrantScheme: 'http',
  })
  const proxy = await startLocalTlsGrantProxy(
    (pathname) =>
      pathname.startsWith('/v2/') || pathname.startsWith('/v3/')
        ? simulator.url
        : isModelPath(pathname)
          ? modelSimulator.url
          : platform.url,
    platform.url,
  )
  return { simulator, modelSimulator, platform, proxy }
}

function seedSpeech(modelSimulator: Mp005Simulator, ns: string): void {
  seedCredential(modelSimulator, ns, 'speech-cred', 'http', 'encrypted')
  for (const profileKey of ['speech-analysis-default', 'speech-analysis-review']) {
    modelSimulator.seedProfile(ns, {
      purpose: 'speech.analysis',
      profileKey,
      displayName: `合成语音分析 ${profileKey}`,
      modelId: `vendor-speech-${profileKey}`,
      provider: 'http',
      credentialAlias: 'speech-cred',
      capabilities: ['speech.analysis'],
      parameters: {},
    })
  }
}

function reqBaseOf(
  sc: RemakeScenario,
  res: string,
  opts: { workbench?: 'ic' | 'cy' | 'jm'; projectId?: string },
): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${opts.workbench ?? sc.group.workbench}/projects/${opts.projectId ?? sc.project.id}/${res}`
}

async function closeAll(input: {
  getState: () => { running: RunningProcess | undefined }
  proxy: LocalTlsGrantProxy
  container: Pick<TestPostgres, 'stop'>
  platform: AssetsPlatformStub
  modelSimulator: Mp005Simulator
  simulator: Mp003Simulator
}): Promise<void> {
  await input
    .getState()
    .running?.stop()
    .catch(() => undefined)
  await input.proxy.close().catch(() => undefined)
  await input.container.stop().catch(() => undefined)
  await input.platform.close().catch(() => undefined)
  await input.modelSimulator.close().catch(() => undefined)
  await input.simulator.close().catch(() => undefined)
}

function sendReq(
  base: string,
  sc: RemakeScenario,
  res: string,
  suffix: string,
  opts: {
    method?: string
    cookie?: string
    body?: unknown
    workbench?: 'ic' | 'cy' | 'jm'
    projectId?: string
  } = {},
): Promise<ApiResponse> {
  return createApiClient(base).request(`${reqBaseOf(sc, res, opts)}${suffix}`, {
    method: opts.method ?? 'GET',
    cookie: opts.cookie ?? sc.group.account.cookie,
    ...(opts.body === undefined ? {} : { body: opts.body }),
  })
}

function makeContext(
  space: TestSpace,
  getState: () => { running: RunningProcess | undefined; base: string },
): PermissionContext {
  return {
    client: createApiClient(getState().base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => getState().running?.output() ?? '',
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function buildFacade(input: {
  simulator: Mp003Simulator
  modelSimulator: Mp005Simulator
  platform: AssetsPlatformStub
  proxy: LocalTlsGrantProxy
  container: Pick<TestPostgres, 'adminUrl' | 'stop'>
  space: TestSpace
  getState: () => { running: RunningProcess | undefined; base: string }
  startApi: (extraEnv?: Record<string, string>) => Promise<void>
}): RemakePlanHarness {
  const scenarios = new Map<string, RemakeScenario>()
  const context = () => makeContext(input.space, input.getState)
  const scenario = async (label: string, workbench: 'ic' | 'cy' | 'jm' = 'ic') => {
    const key = `${workbench}:${label}`
    const existing = scenarios.get(key)
    if (existing) return existing
    const group = await createSyntheticGroup(context(), `rmp-${label}`, workbench)
    const created = { group, project: await createGroupProject(context(), group, `复刻计划-${label}`) }
    scenarios.set(key, created)
    return created
  }
  return {
    get base() {
      return input.getState().base
    },
    simulator: input.simulator,
    modelSimulator: input.modelSimulator,
    platform: input.platform,
    space: input.space,
    context,
    scenario,
    uploadMedia: (sc, media) =>
      uploadNewAsset(context(), sc.group, sc.project, {
        ...media,
        name: media.fileName,
        purpose: media.purpose ?? 'reference',
      }),
    replaceCurrentVersion: (sc, assetId, candidateSha256) =>
      context().client.request(`${assetsPath(sc.group, sc.project.id)}/${assetId}/replace`, {
        method: 'POST',
        cookie: sc.group.account.cookie,
        body: { candidateSha256 },
      }),
    refReq: (sc, suffix, opts) => sendReq(input.getState().base, sc, 'remake-references', suffix, opts),
    planReq: (sc, suffix, opts) => sendReq(input.getState().base, sc, 'remake-plans', suffix, opts),
    seedSpeechProfiles: (ns) => seedSpeech(input.modelSimulator, ns),
    seedOcrProfiles: (ns) => seedLProfiles(input.modelSimulator, ns),
    fetchGrant: input.proxy.fetchGrant,
    restart: async (extraEnv = {}) => {
      await input.getState().running?.stop()
      await input.startApi(extraEnv)
    },
    close: () => closeAll(input),
  }
}

export async function startRemakePlanHarness(): Promise<RemakePlanHarness> {
  const sims = await startSimulators()
  const overrideAdminUrl = process.env.OPTISENSUS_TEST_POSTGRES_ADMIN_URL
  const container: Pick<TestPostgres, 'adminUrl' | 'stop'> = overrideAdminUrl
    ? { adminUrl: overrideAdminUrl, stop: async () => undefined }
    : await startTestPostgres()
  const space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords: createRolePasswords(),
    batch: syntheticBatch('rmp'),
  })
  const state: { running: RunningProcess | undefined; base: string } = { running: undefined, base: '' }
  const startApi = async (extraEnv: Record<string, string> = {}) => {
    const started = await startOnFreePort({
      args: [apiEntry],
      cwd: root,
      env: (port) => ({
        ...process.env,
        NODE_EXTRA_CA_CERTS: sims.proxy.caCertPath,
        ...buildApiEnv(space, sims.proxy.proxyUrl, port, extraEnv),
      }),
      health: (port) => `http://127.0.0.1:${port}/health`,
      label: 'IC-015-B API',
    })
    state.running = started.running
    state.base = `http://127.0.0.1:${started.port}`
  }
  await startApi()
  return buildFacade({ ...sims, container, space, getState: () => state, startApi })
}
