import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import {
  assetsPath,
  createGroupProject,
  uploadNewAsset,
  type AssetVersionView,
  type UploadedAsset,
} from './assets-http-flow.mts'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createSyntheticGroup, type ProjectIdentity, type SyntheticGroup } from './projects-http-flow.mts'
import { startMp003Simulator, type Mp003Simulator } from './mp-003-simulator.mts'

export type RemakeProbe = {
  assetVersionId: string
  sourceObjectVersion: string
  width: number
  height: number
  codedWidth: number
  codedHeight: number
  rotation: number
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  frameRateNumerator: number
  frameRateDenominator: number
  endConfirmed: boolean
  endReason?: string
  hasAudio: boolean
  videoCodec: string
  audioCodec?: string
  formatName: string
}

export type RemakeReferenceView = {
  id: string
  assetId: string
  sourceVersionId: string
  sourceObjectVersion: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  durationSeconds: string | null
  probe: RemakeProbe
  createdAt: string
}

export type RemakeFrameBasis = {
  sourceVersionId: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceByteSize: number
  sourceWidth: number
  sourceHeight: number
  requestedSeconds: string
  pointSeconds: string
  durationSeconds: string
  frameDurationSeconds: string
  selection: {
    strategy: 'timestamp'
    point: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  }
  actual: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  actualSeconds: string
  output: {
    contentType: string
    sha256: string
    byteSize: number
    objectVersion: string
    width: number
    height: number
  }
}

export type RemakeFrameView = {
  id: string
  referenceId: string
  requestKey: string
  status: 'pending' | 'ready' | 'rejected'
  requestedSeconds: string
  pointSeconds: string | null
  durationSeconds: string | null
  selection: unknown
  taskId: string
  intentKey: string
  taskStatus: string
  executionId: string | null
  usageId: string | null
  error: { code: string; message: string; reason?: string } | null
  basis: RemakeFrameBasis | null
  createdAt: string
  updatedAt: string
  verifiedAt: string | null
}

export type RemakeScenario = {
  readonly group: SyntheticGroup
  readonly project: ProjectIdentity
}

export type RemakeRequestOptions = {
  method?: string
  body?: unknown
  cookie?: string
  workbench?: 'ic' | 'cy' | 'jm'
  projectId?: string
}

export type RemakeHarness = {
  readonly base: string
  readonly simulator: Mp003Simulator
  readonly platform: AssetsPlatformStub
  readonly space: TestSpace
  context(): PermissionContext
  scenario(label?: string, workbench?: 'ic' | 'cy' | 'jm'): Promise<RemakeScenario>
  uploadVideo(
    sc: RemakeScenario,
    input?: {
      fileName?: string
      contentType?: string
      name?: string
      bytes?: Buffer
      seed?: number
      assetId?: string
    },
  ): Promise<UploadedAsset>
  replaceCurrentVersion(sc: RemakeScenario, assetId: string, candidateSha256: string): Promise<ApiResponse>
  request(sc: RemakeScenario, suffix: string, options?: RemakeRequestOptions): Promise<ApiResponse>
  importReference(sc: RemakeScenario, body: unknown, options?: RemakeRequestOptions): Promise<ApiResponse>
  listReferences(sc: RemakeScenario, options?: RemakeRequestOptions): Promise<ApiResponse>
  getReference(sc: RemakeScenario, referenceId: string, options?: RemakeRequestOptions): Promise<ApiResponse>
  createFrame(
    sc: RemakeScenario,
    referenceId: string,
    body: unknown,
    options?: RemakeRequestOptions,
  ): Promise<ApiResponse>
  listFrames(sc: RemakeScenario, referenceId: string, options?: RemakeRequestOptions): Promise<ApiResponse>
  getFrame(
    sc: RemakeScenario,
    referenceId: string,
    frameId: string,
    options?: RemakeRequestOptions,
  ): Promise<ApiResponse>
  reconcileFrame(
    sc: RemakeScenario,
    referenceId: string,
    frameId: string,
    options?: RemakeRequestOptions,
  ): Promise<ApiResponse>
  output(): string
  restart(): Promise<void>
  close(): Promise<void>
}

type HarnessContext = {
  readonly simulator: Mp003Simulator
  readonly platform: AssetsPlatformStub
  readonly proxy: { readonly url: string; close: () => Promise<void> }
  readonly container: TestPostgres
  readonly space: TestSpace
  running: RunningProcess | undefined
  base: string
  readonly scenarios: Map<string, RemakeScenario>
}

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

const FORWARD_SKIP = new Set([
  'host',
  'connection',
  'content-length',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

const RESPONSE_SKIP = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

async function requestBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks)
}

async function forward(
  targetBase: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || FORWARD_SKIP.has(name.toLowerCase())) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  const body = await requestBody(request)
  const upstream = await fetch(`${targetBase}${request.url ?? '/'}`, {
    method: request.method ?? 'GET',
    headers,
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'manual',
  })
  const payload = Buffer.from(await upstream.arrayBuffer())
  const responseHeaders: Record<string, string> = {}
  for (const [name, value] of upstream.headers.entries()) {
    if (RESPONSE_SKIP.has(name.toLowerCase()) || name.toLowerCase() === 'set-cookie') continue
    responseHeaders[name] = value
  }
  response.writeHead(upstream.status, {
    ...responseHeaders,
    'content-length': String(payload.length),
  })
  response.end(payload)
}

async function startCombinedProxy(
  targetFor: (pathname: string) => string,
): Promise<{ readonly url: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    void forward(targetFor(pathname), request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ code: 'PLATFORM_UNAVAILABLE', message: '组合测试桩转发失败' }))
    })
  })
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('组合测试桩未取得端口')
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    },
  }
}

export function syntheticVideo(seed: number, length = 64): Buffer {
  const bytes = Buffer.alloc(length, (seed % 200) + 20)
  Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex').copy(bytes, 0)
  if (length >= 32) bytes.writeUInt32BE(seed >>> 0, 28)
  return bytes
}

type RemakeBody = { status?: string; reference?: RemakeReferenceView; references?: RemakeReferenceView[] }
type FrameBody = { status?: string; frame?: RemakeFrameView; frames?: RemakeFrameView[] }

let ctx: HarnessContext

export function referenceOf(response: ApiResponse, status: number): RemakeReferenceView {
  if (response.status !== status) {
    throw new Error(`参考片响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as RemakeBody
  if (body.status !== 'ok' || !body.reference) throw new Error(`参考片响应缺失: ${response.text}`)
  return body.reference
}

export function referencesOf(response: ApiResponse, status = 200): RemakeReferenceView[] {
  if (response.status !== status) {
    throw new Error(`参考片列表响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as RemakeBody
  if (body.status !== 'ok' || !Array.isArray(body.references)) {
    throw new Error(`参考片列表缺失: ${response.text}`)
  }
  return body.references
}

export function frameOf(response: ApiResponse, status: number): RemakeFrameView {
  if (response.status !== status) {
    throw new Error(`取帧响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as FrameBody
  if (body.status !== 'ok' || !body.frame) throw new Error(`取帧响应缺失: ${response.text}`)
  return body.frame
}

export function framesOf(response: ApiResponse, status = 200): RemakeFrameView[] {
  if (response.status !== status) {
    throw new Error(`取帧列表响应异常 ${response.status}: ${response.text}`)
  }
  const body = response.body as FrameBody
  if (body.status !== 'ok' || !Array.isArray(body.frames)) {
    throw new Error(`取帧列表缺失: ${response.text}`)
  }
  return body.frames
}

export function assertNoRemakeLeaks(value: unknown, label = '响应'): void {
  const text =
    typeof value === 'object' && value !== null && 'text' in value
      ? String((value as { text: unknown }).text)
      : JSON.stringify(value)
  for (const field of [
    'ownerNamespace',
    'owner_namespace',
    'createdByUserId',
    'created_by_user_id',
    'objectKey',
    'object_key',
    'http://',
    'https://',
    'media-grants',
    '/v1/cos/',
  ]) {
    if (text.includes(field)) throw new Error(`${label} 不得包含 ${field}: ${text}`)
  }
}

function permissionContext(): PermissionContext {
  return {
    client: createApiClient(ctx.base),
    authUrl: ctx.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: ctx.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => ctx.running?.output() ?? '',
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function apiEnv(port: number): Record<string, string> {
  const env = ctx.space.runtimeEnv
  return {
    ...env,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: ctx.proxy.url,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL!,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL!,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL!,
    OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL!,
    OPTISENSUS_CANVAS_DATABASE_URL: env.OPTISENSUS_CANVAS_DATABASE_URL!,
    OPTISENSUS_OBSERVABILITY_DATABASE_URL: env.OPTISENSUS_OBSERVABILITY_DATABASE_URL!,
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_TOKEN: adminToken,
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
  }
}

async function startApi(): Promise<void> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({ ...process.env, ...apiEnv(port) }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '视频复刻 API',
  })
  ctx.running = started.running
  ctx.base = `http://127.0.0.1:${started.port}`
}

async function scenarioFor(label: string, workbench: 'ic' | 'cy' | 'jm'): Promise<RemakeScenario> {
  const key = `${workbench}:${label}`
  const existing = ctx.scenarios.get(key)
  if (existing) return existing
  const context = permissionContext()
  const group = await createSyntheticGroup(context, `remake-${label}`, workbench)
  const project = await createGroupProject(context, group, `复刻项目-${label}`)
  const created = { group, project }
  ctx.scenarios.set(key, created)
  return created
}

function remakePath(sc: RemakeScenario, workbench = sc.group.workbench, projectId = sc.project.id): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${workbench}/projects/${projectId}/remake-references`
}

async function request(
  sc: RemakeScenario,
  suffix: string,
  options: RemakeRequestOptions = {},
): Promise<ApiResponse> {
  const base = remakePath(sc, options.workbench, options.projectId)
  return createApiClient(ctx.base).request(`${base}${suffix}`, {
    method: options.method ?? 'GET',
    cookie: options.cookie ?? sc.group.account.cookie,
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

async function uploadVideo(
  sc: RemakeScenario,
  input: {
    fileName?: string
    contentType?: string
    name?: string
    bytes?: Buffer
    seed?: number
    assetId?: string
  } = {},
): Promise<UploadedAsset> {
  const bytes = input.bytes ?? syntheticVideo(input.seed ?? 1)
  const contentType = input.contentType ?? 'video/mp4'
  return uploadNewAsset(permissionContext(), sc.group, sc.project, {
    fileName: input.fileName ?? '参考片.mp4',
    contentType,
    bytes,
    name: input.name ?? '参考片',
    category: contentType.startsWith('video/') ? 'video' : 'image',
    purpose: 'reference',
    ...(input.assetId === undefined ? {} : { assetId: input.assetId }),
  })
}

async function replaceCurrentVersion(
  sc: RemakeScenario,
  assetId: string,
  candidateSha256: string,
): Promise<ApiResponse> {
  return permissionContext().client.request(`${assetsPath(sc.group, sc.project.id)}/${assetId}/replace`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { candidateSha256 },
  })
}

export async function startRemakeHarness(): Promise<RemakeHarness> {
  const simulator = await startMp003Simulator()
  const platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: 16,
    readGrantTtlSeconds: 60,
    readGrantScheme: 'https',
  })
  const proxy = await startCombinedProxy((pathname) =>
    pathname.startsWith('/v2/') || pathname.startsWith('/v3/') ? simulator.url : platform.url,
  )
  const container = await startTestPostgres()
  let space: TestSpace
  try {
    space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('remake'),
    })
    ctx = {
      simulator,
      platform,
      proxy,
      container,
      space,
      running: undefined,
      base: '',
      scenarios: new Map(),
    }
    await startApi()
  } catch (error) {
    await ctx?.running?.stop().catch(() => undefined)
    await proxy.close().catch(() => undefined)
    await container.stop().catch(() => undefined)
    await platform.close().catch(() => undefined)
    await simulator.close().catch(() => undefined)
    throw error
  }
  return {
    get base() {
      return ctx.base
    },
    simulator,
    platform,
    space,
    context: permissionContext,
    scenario: scenarioFor,
    uploadVideo,
    replaceCurrentVersion,
    request,
    importReference: (sc, body, options = {}) => request(sc, '', { method: 'POST', body, ...options }),
    listReferences: (sc, options = {}) => request(sc, '', options),
    getReference: (sc, referenceId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}`, options),
    createFrame: (sc, referenceId, body, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames`, { method: 'POST', body, ...options }),
    listFrames: (sc, referenceId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames`, options),
    getFrame: (sc, referenceId, frameId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames/${encodeURIComponent(frameId)}`, options),
    reconcileFrame: (sc, referenceId, frameId, options = {}) =>
      request(sc, `/${encodeURIComponent(referenceId)}/frames/${encodeURIComponent(frameId)}/reconcile`, {
        method: 'POST',
        ...options,
      }),
    output: () => ctx.running?.output() ?? '',
    restart: async () => {
      await ctx.running?.stop()
      await startApi()
    },
    close: async () => {
      await ctx.running?.stop().catch(() => undefined)
      await ctx.proxy.close().catch(() => undefined)
      await ctx.container.stop().catch(() => undefined)
      await ctx.platform.close().catch(() => undefined)
      await ctx.simulator.close().catch(() => undefined)
    },
  }
}

export type RemakeAssetVersion = AssetVersionView
