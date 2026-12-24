import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { ApiResponse } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  type FlowContext,
} from './identity-http-fixtures.mts'
import { createApiClient } from './identity-http-client.mts'
import type { Mp003Simulator, ProbeFixture, TranscodeFixture } from './mp-003-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import {
  assetsPath,
  readGrantBytes,
  requestReadGrant,
  uploadNewAsset,
  type UploadedAsset,
} from './assets-http-flow.mts'

export const UHD_PROBE: ProbeFixture = {
  width: 3840,
  height: 2160,
  codedWidth: 3840,
  codedHeight: 2160,
  rotation: 0,
  firstPts: 500,
  durationPts: 6000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  frameRateNumerator: 24_000,
  frameRateDenominator: 1001,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
}

export type PreviewScenario = {
  ctx: PermissionContext
  platform: AssetsPlatformStub
  simulator: Mp003Simulator
  cacheDir: string
  group: SyntheticGroup
  project: ProjectIdentity
  asset: UploadedAsset
}

export function previewContext(
  env: ApiHttpTestEnvironment,
): PermissionContext & { assetsPlatform: AssetsPlatformStub } {
  assert.ok(env.simulator, '测试环境需启用 media 模拟器')
  assert.ok(env.previewCacheDir, '测试环境需启用预览缓存目录')
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
    assetsPlatform: env.platform,
  }
}

export function syntheticVideo(seed: number, length = 48): Buffer {
  const bytes = Buffer.alloc(length, (seed * 7) % 251)
  Buffer.from([0x00, 0x00, 0x00, 0x18]).copy(bytes, 0)
  bytes.write('ftypisom', 4, 'ascii')
  bytes.writeUInt32BE(seed >>> 0, length - 4)
  return bytes
}

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function uploadPreviewAsset(
  scenario: {
    ctx: PermissionContext
    group: SyntheticGroup
    project: ProjectIdentity
  },
  input: { bytes?: Buffer; name?: string; seed?: number } = {},
): Promise<UploadedAsset> {
  const bytes = input.bytes ?? syntheticVideo(input.seed ?? 1)
  return uploadNewAsset(scenario.ctx, scenario.group, scenario.project, {
    fileName: `${input.name ?? '预览视频'}.mp4`,
    contentType: 'video/mp4',
    bytes,
    name: input.name ?? '预览视频',
    category: 'video',
    purpose: 'source',
  })
}

export async function preparePreviewScenario(
  env: ApiHttpTestEnvironment,
  label: string,
  options: { seed?: number; probe?: ProbeFixture; fixture?: TranscodeFixture } = {},
): Promise<PreviewScenario> {
  const ctx = previewContext(env)
  const group = await createSyntheticGroup(ctx, `preview-${label}`, 'ic')
  const project = await createNamedProject(ctx, group, `预览项目 ${label}`)
  const asset = await uploadPreviewAsset({ ctx, group, project }, { seed: options.seed ?? 1, name: label })
  assert.ok(env.simulator)
  assert.ok(env.previewCacheDir)
  env.simulator.setProbe(asset.version.versionId, { ...UHD_PROBE, ...options.probe })
  env.simulator.setTranscodeFixture(
    asset.version.versionId,
    options.fixture ?? proxyFixture(syntheticVideo(100)),
  )
  return {
    ctx,
    platform: env.platform,
    simulator: env.simulator,
    cacheDir: env.previewCacheDir,
    group,
    project,
    asset,
  }
}

export function proxyFixture(bytes: Buffer, overrides: TranscodeFixture = {}): TranscodeFixture {
  return {
    bytes,
    durationPts: 6000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    ...overrides,
  }
}

export function previewPath(
  group: SyntheticGroup,
  project: ProjectIdentity,
  assetId: string,
  versionId: string,
  suffix = '',
): string {
  return `${assetsPath(group, project.id)}/${assetId}/versions/${versionId}/preview${suffix}`
}

export type PreviewRequest = {
  group: SyntheticGroup
  project: ProjectIdentity
  assetId: string
  versionId: string
  cookie?: string
}

export function requestPreview(
  ctx: PermissionContext,
  request: PreviewRequest,
  suffix = '',
  body?: unknown,
): Promise<ApiResponse> {
  return ctx.client.request(
    previewPath(request.group, request.project, request.assetId, request.versionId, suffix),
    {
      method: 'POST',
      cookie: request.cookie ?? request.group.account.cookie,
      body: body ?? {},
    },
  )
}

export function ensurePreview(ctx: PermissionContext, request: PreviewRequest): Promise<ApiResponse> {
  return requestPreview(ctx, request, '', {})
}

export function mapPreview(
  ctx: PermissionContext,
  request: PreviewRequest,
  seconds: string | number,
): Promise<ApiResponse> {
  return requestPreview(ctx, request, '/map', { seconds })
}

export function releaseLease(
  ctx: PermissionContext,
  request: PreviewRequest,
  body: unknown = {},
): Promise<ApiResponse> {
  return requestPreview(ctx, request, '/lease/release', body)
}

export function cleanupPreview(ctx: PermissionContext, request: PreviewRequest): Promise<ApiResponse> {
  return requestPreview(ctx, request, '/cleanup', {})
}

export function previewRequestOf(scenario: PreviewScenario, cookie?: string): PreviewRequest {
  return {
    group: scenario.group,
    project: scenario.project,
    assetId: scenario.asset.asset.id,
    versionId: scenario.asset.version.versionId,
    ...(cookie === undefined ? {} : { cookie }),
  }
}

export async function fetchUrlBytes(url: string): Promise<{ status: number; bytes: Buffer }> {
  const response = await fetch(url)
  return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) }
}

export function submissionsOf(simulator: Mp003Simulator, assetVersionId: string) {
  return simulator.requests.filter(
    (entry) =>
      entry.method === 'POST' &&
      entry.path === '/v3/media/jobs' &&
      typeof entry.body === 'object' &&
      entry.body !== null &&
      (entry.body as Record<string, unknown>).assetVersionId === assetVersionId,
  )
}

export function executionsOf(simulator: Mp003Simulator, assetVersionId: string) {
  return [...simulator.executions.values()].filter((execution) => execution.assetVersionId === assetVersionId)
}

export async function cacheScopes(cacheDir: string): Promise<string[]> {
  try {
    return (await readdir(cacheDir)).sort()
  } catch {
    return []
  }
}

export async function cacheFilesOf(cacheDir: string, scopeHash: string): Promise<string[]> {
  try {
    return (await readdir(join(cacheDir, scopeHash))).sort()
  } catch {
    return []
  }
}

export function ensureReadyBody(response: ApiResponse): Record<string, unknown> {
  assert.equal(response.status, 200, `预览生成响应异常: ${response.text}`)
  return response.body as Record<string, unknown>
}

export async function assertOriginalReadable(
  ctx: PermissionContext,
  scenario: PreviewScenario,
): Promise<void> {
  const grant = await requestReadGrant(
    ctx,
    scenario.group,
    scenario.project,
    scenario.asset.asset.id,
    scenario.asset.version.versionId,
    'transfer',
  )
  const read = await readGrantBytes(grant)
  assert.equal(read.status, 200)
  assert.deepEqual(read.bytes, scenario.asset.bytes)
}

export type { FlowContext }
