import { bindWebApi } from './platform-admin-web.ts'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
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
  startAssetsPlatformStub,
  type AssetsPlatformStub,
} from '../../../api/test/support/assets-platform-stub.mts'
import { startMp003Simulator, type Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { startPlatformGateway, type PlatformGateway } from '../../../api/test/support/platform-gateway.mts'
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

const execFileAsync = promisify(execFile)
const screenshotDir = resolve(root, process.env.SH002_SCREENSHOT_DIR ?? '.scratch/delivery/evidence/sh-002-p')

export type PreviewWebServices = {
  apiBase: string
  webBase: string
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  email: string
  password: string
  workspaceId: string
  projectId: string
  assetId: string
  versionId: string
  referenceId: string
  accountCookie: string
  sourceSha256: string
  proxySha256: string
  playbackProxy: Awaited<ReturnType<typeof generatePreviewProxy>>
  close: () => Promise<void>
}

function databaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}

function apiEnv(
  port: number,
  space: TestSpace,
  platformUrl: string,
  webPort: number,
  cacheDir: string,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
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
    OPTISENSUS_PREVIEW_CACHE_DIR: cacheDir,
    OPTISENSUS_PREVIEW_WAIT_MS: '150',
    OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS: '60',
    OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: '0',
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

async function startApi(
  space: TestSpace,
  platformUrl: string,
  webPort: number,
  cacheDir: string,
): Promise<Started> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, space, platformUrl, webPort, cacheDir),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: 'SH-002 业务 API',
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
}

async function startWeb(webPort: number, apiBase: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'SH-002 Web',
  })
  return { process: running, base: `http://127.0.0.1:${webPort}` }
}

export async function generatePreviewProxy() {
  const fps = 30
  const seconds = 1
  const timescale = fps * 1000
  const work = await mkdtemp(join(tmpdir(), 'sh002-proxy-'))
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
        `testsrc2=size=404x720:rate=${fps}:duration=${seconds}`,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-video_track_timescale',
        String(timescale),
        '-movflags',
        '+faststart',
        output,
      ],
      { timeout: 60000 },
    )
    return {
      bytes: await readFile(output),
      durationPts: seconds * timescale,
      timeBaseNumerator: 1,
      timeBaseDenominator: timescale,
    }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

function syntheticSourceBytes(): Buffer {
  const bytes = Buffer.alloc(48, 0x12)
  Buffer.from([0x00, 0x00, 0x00, 0x18]).copy(bytes, 0)
  bytes.write('ftypisom', 4, 'ascii')
  bytes.writeUInt32BE(0x406b7631, 44)
  return bytes
}

function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function uploadSourceVideo(
  apiBase: string,
  cookie: string,
  workspaceId: string,
  projectId: string,
  bytes: Buffer,
): Promise<{ assetId: string; versionId: string; referenceId: string }> {
  const base = `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/assets`
  const started = await fetch(`${apiBase}${base}/uploads`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      fileName: '4k-rotated-vfr.mp4',
      contentType: 'video/mp4',
      byteSize: bytes.length,
    }),
  })
  if (started.status !== 201) assert.fail(`创建上传会话失败: ${await started.text()}`)
  const upload = ((await started.json()) as { upload: Record<string, unknown> }).upload
  const grantUrl = String((upload.uploadGrant as { url: string }).url)
  const uploadId = String(upload.uploadId)
  const partSize = Number(upload.partSizeBytes)
  const partCount = Number(upload.partCount)
  assert.equal(partCount, Math.ceil(bytes.length / partSize))
  for (let index = 0; index < partCount; index += 1) {
    const chunk = bytes.subarray(index * partSize, (index + 1) * partSize)
    const separator = grantUrl.includes('?') ? '&' : '?'
    const put = await fetch(`${grantUrl}${separator}partNumber=${index + 1}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4' },
      body: chunk as unknown as BodyInit,
    })
    if (put.status !== 200) assert.fail(`分片 ${index + 1} 上传失败: ${await put.text()}`)
  }
  const completed = await fetch(`${apiBase}${base}/uploads/${uploadId}/complete`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      sha256: sha256Of(bytes),
      name: '4K 旋转变帧率合成素材',
      category: 'video',
      purpose: 'source',
    }),
  })
  if (completed.status !== 201) assert.fail(`完成上传失败: ${await completed.text()}`)
  const body = (await completed.json()) as {
    asset: { id: string }
    version: { versionId: string }
    reference?: { id: string }
  }
  assert.ok(body.reference?.id, '上传完成响应应包含素材引用')
  return {
    assetId: body.asset.id,
    versionId: body.version.versionId,
    referenceId: body.reference.id,
  }
}

function configureFixtures(simulator: Mp003Simulator, versionId: string, proxyBytes: Buffer): void {
  simulator.setProbe(versionId, {
    width: 2160,
    height: 3840,
    codedWidth: 3840,
    codedHeight: 2160,
    rotation: 90,
    firstPts: 500,
    durationPts: 4200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    frameRateNumerator: 30_000,
    frameRateDenominator: 1001,
    endConfirmed: false,
    endReason: 'moov_pts_missing',
    hasAudio: false,
    videoCodec: 'h264',
    formatName: 'mp4',
  })
  // SH-002 的缺帧场景单独模拟覆盖到 3 秒，实播核验使用 playbackProxy。
  simulator.setTranscodeFixture(versionId, {
    bytes: proxyBytes,
    durationPts: 3000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
}

type CloseParts = {
  web?: Started | undefined
  api?: Started | undefined
  gateway?: PlatformGateway | undefined
  simulator?: Mp003Simulator | undefined
  platform?: AssetsPlatformStub | undefined
  container?: TestPostgres | undefined
  cacheDir?: string | undefined
}

async function closeParts(parts: CloseParts): Promise<void> {
  await parts.web?.process.stop().catch(() => undefined)
  await parts.api?.process.stop().catch(() => undefined)
  await parts.gateway?.close().catch(() => undefined)
  await parts.simulator?.close().catch(() => undefined)
  await parts.platform?.close().catch(() => undefined)
  await parts.container?.stop().catch(() => undefined)
  if (parts.cacheDir !== undefined) {
    await rm(parts.cacheDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

type PlatformStack = {
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  gateway: PlatformGateway
}

async function startPlatformStack(parts: CloseParts, playable: boolean): Promise<PlatformStack> {
  let host = ''
  const platform = await startAssetsPlatformStub({
    ...identity,
    environment: 'test',
    publicKey: keyPair.publicKey,
    partSizeBytes: playable ? 65536 : 8,
    ...(playable && { readGrantHost: () => host, cors: true }),
  })
  parts.platform = platform
  const simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  parts.simulator = simulator
  const gateway = await startPlatformGateway({
    routes: [
      { prefix: '/v3/', target: simulator.url },
      { prefix: '/v2/', target: simulator.url },
    ],
    fallback: platform.url,
  })
  host = new URL(gateway.url).host
  parts.gateway = gateway
  return { platform, simulator, gateway }
}

export async function startPreviewWebServices(
  startDatabase = startTestPostgres,
  playable = false,
): Promise<PreviewWebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const playbackProxy = await generatePreviewProxy()
  const sourceBytes = playable ? playbackProxy.bytes : syntheticSourceBytes()
  const parts: CloseParts = {}
  try {
    const { platform, simulator, gateway } = await startPlatformStack(parts, playable)
    const cacheDir = await mkdtemp(join(tmpdir(), 'optisensus-preview-web-'))
    parts.cacheDir = cacheDir
    const container = await startDatabase()
    parts.container = container
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('sh002web'),
    })
    const webPort = await freePort()
    const api = await startApi(space, gateway.url, webPort, cacheDir)
    parts.api = api
    const web = await startWeb(webPort, api.base)
    parts.web = web
    const email = 'web-sh-002-owner@example.test'
    const account = await createSessionAccount(api.base, email, 'SH-002 预览用户')
    const workspaceId = await createWorkspace(api.base, email, 'SH-002 预览空间')
    await grantEntitlement(api.base, account.cookie, workspaceId, 'ic')
    const project = await createProject(api.base, account.cookie, workspaceId, 'ic', 'SH-002 浏览器预览项目')
    const uploaded = await uploadSourceVideo(api.base, account.cookie, workspaceId, project.id, sourceBytes)
    configureFixtures(simulator, uploaded.versionId, playbackProxy.bytes)
    let closed = false
    return {
      apiBase: api.base,
      webBase: web.base,
      platform,
      simulator,
      email,
      password: permissionPasswords.changed,
      workspaceId,
      projectId: project.id,
      assetId: uploaded.assetId,
      versionId: uploaded.versionId,
      referenceId: uploaded.referenceId,
      accountCookie: account.cookie,
      sourceSha256: sha256Of(sourceBytes),
      proxySha256: sha256Of(playbackProxy.bytes),
      playbackProxy,
      close: async () => {
        if (closed) return
        closed = true
        await closeParts(parts)
      },
    }
  } catch (error) {
    await closeParts(parts)
    throw error
  }
}

export async function previewScreenshot(
  page: { screenshot: (options: { path: string; fullPage: boolean }) => Promise<unknown> },
  name: string,
): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}
