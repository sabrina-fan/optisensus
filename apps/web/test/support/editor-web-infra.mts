import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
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
import { startMp003Simulator, type Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { startMp005Simulator, type Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import {
  startPlatformGateway,
  type PlatformGateway,
  type PlatformGatewayRoute,
} from '../../../api/test/support/platform-gateway.mts'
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

const execFileAsync = promisify(execFile)

export type Started = { process: RunningProcess; base: string }
export type UploadedAsset = { assetId: string; versionId: string; sha256: string }
export type EditorRuntime = {
  api: Started
  web: Started
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  speechSimulator?: Mp005Simulator
  gateway: PlatformGateway
  container: TestPostgres
  cacheDir: string
}

function databaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}

type ApiEnvInput = {
  port: number
  space: TestSpace
  platformUrl: string
  webPort: number
  cacheDir: string
  extraEnv?: Record<string, string> | undefined
}

function apiEnv(input: ApiEnvInput): NodeJS.ProcessEnv {
  const { port, space, platformUrl, webPort, cacheDir, extraEnv } = input
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_TOKEN: adminToken,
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
    OPTISENSUS_PREVIEW_CACHE_DIR: cacheDir,
    OPTISENSUS_PREVIEW_WAIT_MS: '150',
    OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS: '60',
    OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: '3600',
    ...extraEnv,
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

type StartApiInput = {
  space: TestSpace
  platformUrl: string
  webPort: number
  cacheDir: string
  label: string
  extraEnv?: Record<string, string> | undefined
}

async function startApi(input: StartApiInput): Promise<Started> {
  const { space, platformUrl, webPort, cacheDir, label, extraEnv } = input
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv({ port, space, platformUrl, webPort, cacheDir, extraEnv }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label,
  })
  return { process: started.running, base: `http://127.0.0.1:${started.port}` }
}

async function startWeb(webPort: number, apiBase: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'CY-001 Web',
  })
  return { process: running, base: `http://127.0.0.1:${webPort}` }
}

export async function generateProxyBytes(): Promise<Buffer> {
  const work = await mkdtemp(join(tmpdir(), 'cy001-proxy-'))
  try {
    const output = join(work, 'proxy.mp4')
    await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=404x720:rate=24:duration=2',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        output,
      ],
      { timeout: 60000 },
    )
    return await readFile(output)
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function generateReplacementPng(): Promise<Buffer> {
  const work = await mkdtemp(join(tmpdir(), 'cy001-image-'))
  try {
    const output = join(work, 'replacement.png')
    await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=240x426:rate=1', '-frames:v', '1', output],
      { timeout: 60000 },
    )
    return await readFile(output)
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function syntheticSourceBytes(): Buffer {
  const bytes = Buffer.alloc(48, 0x12)
  Buffer.from([0x00, 0x00, 0x00, 0x18]).copy(bytes, 0)
  bytes.write('ftypisom', 4, 'ascii')
  bytes.writeUInt32BE(0x406b7632, 44)
  return bytes
}

export async function uploadCyAsset(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  projectId: string,
  input: {
    bytes: Buffer
    fileName: string
    contentType: string
    name: string
    category: string
    purpose: string
  },
): Promise<UploadedAsset> {
  const base = `/v1/workbench/workspaces/${workspaceId}/workbenches/cy/projects/${projectId}/assets`
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: cookie }
  const started = await fetch(`${apiBase}${base}/uploads`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.bytes.length,
    }),
  })
  if (started.status !== 201) assert.fail(`创建上传会话失败: ${await started.text()}`)
  const upload = ((await started.json()) as { upload: Record<string, unknown> }).upload
  const grantUrl = String((upload.uploadGrant as { url: string }).url)
  const uploadId = String(upload.uploadId)
  const partSize = Number(upload.partSizeBytes)
  const partCount = Number(upload.partCount)
  assert.equal(partCount, Math.ceil(input.bytes.length / partSize))
  for (let index = 0; index < partCount; index += 1) {
    const chunk = input.bytes.subarray(index * partSize, (index + 1) * partSize)
    const separator = grantUrl.includes('?') ? '&' : '?'
    const put = await fetch(`${grantUrl}${separator}partNumber=${index + 1}`, {
      method: 'PUT',
      headers: { 'Content-Type': input.contentType },
      body: chunk as unknown as BodyInit,
    })
    if (put.status !== 200) assert.fail(`分片 ${index + 1} 上传失败: ${await put.text()}`)
  }
  const sha256 = sha256Of(input.bytes)
  const completed = await fetch(`${apiBase}${base}/uploads/${uploadId}/complete`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sha256,
      name: input.name,
      category: input.category,
      purpose: input.purpose,
    }),
  })
  if (completed.status !== 201) assert.fail(`完成上传失败: ${await completed.text()}`)
  const body = (await completed.json()) as { asset: { id: string }; version: { versionId: string } }
  return { assetId: body.asset.id, versionId: body.version.versionId, sha256 }
}

export function configureFixtures(simulator: Mp003Simulator, versionId: string, proxyBytes: Buffer): void {
  simulator.setProbe(versionId, {
    width: 1080,
    height: 1920,
    codedWidth: 1080,
    codedHeight: 1920,
    rotation: 0,
    firstPts: 0,
    durationPts: 2000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    frameRateNumerator: 30,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: true,
    videoCodec: 'h264',
    audioCodec: 'aac',
    formatName: 'mp4',
  })
  simulator.setTranscodeFixture(versionId, {
    bytes: proxyBytes,
    durationPts: 2000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
}

type CloseParts = {
  web?: Started | undefined
  api?: Started | undefined
  gateway?: PlatformGateway | undefined
  simulator?: Mp003Simulator | undefined
  speechSimulator?: Mp005Simulator | undefined
  platform?: AssetsPlatformStub | undefined
  container?: TestPostgres | undefined
  cacheDir?: string | undefined
}

export async function closeParts(parts: CloseParts): Promise<void> {
  await parts.web?.process.stop().catch(() => undefined)
  await parts.api?.process.stop().catch(() => undefined)
  await parts.gateway?.close().catch(() => undefined)
  await parts.simulator?.close().catch(() => undefined)
  await parts.speechSimulator?.close().catch(() => undefined)
  await parts.platform?.close().catch(() => undefined)
  await parts.container?.stop().catch(() => undefined)
  if (parts.cacheDir !== undefined) {
    await rm(parts.cacheDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

type PlatformStack = {
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  speechSimulator?: Mp005Simulator
  gateway: PlatformGateway
}

type PlatformStackOptions = {
  readGrantTtlSeconds?: number | undefined
  speech?: boolean | undefined
  extraRoutes?: readonly PlatformGatewayRoute[] | undefined
}

async function startPlatformStack(options: PlatformStackOptions): Promise<PlatformStack> {
  const platform = await startAssetsPlatformStub({
    ...identity,
    environment: 'test',
    publicKey: keyPair.publicKey,
    cors: true,
    partSizeBytes: 8,
    ...(options.readGrantTtlSeconds === undefined
      ? {}
      : { readGrantTtlSeconds: options.readGrantTtlSeconds }),
  })
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  const speechSimulator = options.speech
    ? await startMp005Simulator({
        clientId: identity.clientId,
        tenantId: identity.tenantId,
        environment: identity.environment ?? 'test',
        keyId: identity.keyId,
        issuer: identity.issuer,
        audience: identity.audience,
        publicKey: keyPair.publicKey,
        baseScope: identity.scope,
      })
    : undefined
  const routes: PlatformGatewayRoute[] = [{ prefix: '/v3/', target: simulator.url }]
  if (speechSimulator) {
    routes.push(
      { prefix: '/v1/speech/', target: speechSimulator.url },
      { prefix: '/v1/models', target: speechSimulator.url },
    )
  }
  if (options.extraRoutes) routes.push(...options.extraRoutes)
  const gateway = await startPlatformGateway({ routes, fallback: platform.url })
  return speechSimulator === undefined
    ? { platform, simulator, gateway }
    : { platform, simulator, speechSimulator, gateway }
}

export type EditorRuntimeOptions = {
  readGrantTtlSeconds?: number
  extraEnv?: Record<string, string>
  apiLabel?: string
  batchLabel?: string
  speech?: boolean
  extraRoutes?: readonly PlatformGatewayRoute[]
}

export async function startEditorRuntime(options: EditorRuntimeOptions = {}): Promise<EditorRuntime> {
  const { platform, simulator, gateway, speechSimulator } = await startPlatformStack({
    readGrantTtlSeconds: options.readGrantTtlSeconds,
    speech: options.speech,
    extraRoutes: options.extraRoutes,
  })
  const cacheDir = await mkdtemp(join(tmpdir(), 'optisensus-editor-web-'))
  const container = await startTestPostgres()
  let api: Started | undefined
  let web: Started | undefined
  try {
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords,
      batch: syntheticBatch(options.batchLabel ?? 'cy001web'),
    })
    const webPort = await freePort()
    api = await startApi({
      space,
      platformUrl: gateway.url,
      webPort,
      cacheDir,
      label: options.apiLabel ?? 'CY-001 工程剪辑 API',
      extraEnv: options.extraEnv,
    })
    web = await startWeb(webPort, api.base)
    const base = { api, web, platform, simulator, gateway, container, cacheDir }
    return speechSimulator === undefined ? base : { ...base, speechSimulator }
  } catch (error) {
    await closeParts({ web, api, gateway, simulator, speechSimulator, platform, container, cacheDir })
    throw error
  }
}
