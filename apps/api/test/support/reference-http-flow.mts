import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { ApiResponse } from './identity-http-client.mts'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import type { ProbeFixture } from './mp-003-simulator.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import { syntheticVideo } from './preview-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { sha256Hex, uploadNewAsset, type UploadedAsset } from './assets-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import type { WorkspaceRole } from '../../src/access-policy.ts'

export const REFERENCE_PROBE: ProbeFixture = {
  width: 1280,
  height: 720,
  codedWidth: 1280,
  codedHeight: 720,
  rotation: 0,
  firstPts: 0,
  durationPts: 75,
  timeBaseNumerator: 1,
  timeBaseDenominator: 25,
  frameRateNumerator: 25,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
}

export type ReferenceTarget = {
  group: SyntheticGroup
  project: ProjectIdentity
}

export type ReferenceScenario = ReferenceTarget & {
  asset: UploadedAsset
  frame: { bytes: Buffer; sha256: string }
}

export function referenceContext(env: ApiHttpTestEnvironment): PermissionContext {
  assert.ok(env.simulator, '参考片 API 测试需启用 media 模拟器')
  assert.ok(env.modelsSimulator, '参考片 API 测试需启用模型模拟器')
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
  }
}

export function referencePath(
  group: SyntheticGroup,
  projectId: string,
  suffix = '',
  workbench = group.workbench,
): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${workbench}/projects/${projectId}/reference-proposals${suffix}`
}

export function referenceRequest(
  ctx: PermissionContext,
  scenario: ReferenceTarget,
  method: 'GET' | 'POST' | 'PATCH',
  suffix = '',
  body?: unknown,
): Promise<ApiResponse> {
  return referenceRequestWithCookie(ctx, scenario, scenario.group.account.cookie, {
    method,
    suffix,
    ...(body === undefined ? {} : { body }),
  })
}

export function referenceRequestWithCookie(
  ctx: PermissionContext,
  scenario: ReferenceTarget,
  cookie: string,
  request: { method: 'GET' | 'POST' | 'PATCH'; suffix?: string; body?: unknown },
): Promise<ApiResponse> {
  return ctx.client.request(referencePath(scenario.group, scenario.project.id, request.suffix ?? ''), {
    method: request.method,
    cookie,
    ...(request.body === undefined ? {} : { body: request.body }),
  })
}

export function syntheticJpeg(seed: number, length = 96): Buffer {
  const bytes = Buffer.alloc(length, (seed * 11) % 251)
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).copy(bytes, 0)
  bytes.writeUInt32BE(seed >>> 0, length - 4)
  return bytes
}

export function configureVideoFrame(
  env: ApiHttpTestEnvironment,
  asset: UploadedAsset,
  seed: number,
): { bytes: Buffer; sha256: string } {
  assert.ok(env.simulator)
  const bytes = syntheticJpeg(seed)
  env.simulator.setProbe(asset.version.versionId, REFERENCE_PROBE)
  env.simulator.setFrameFixture(asset.version.versionId, { bytes, width: 640, height: 360 })
  return { bytes, sha256: sha256Hex(bytes) }
}

export async function createReferenceScenario(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
  seed = 1,
): Promise<ReferenceScenario> {
  const group = await createSyntheticGroup(ctx, `ref-${label}`, 'cy')
  const project = await createNamedProject(ctx, group, `参考片项目 ${label}`)
  const asset = await uploadNewAsset(ctx, group, project, {
    fileName: `${label}-reference.mp4`,
    contentType: 'video/mp4',
    bytes: syntheticVideo(seed, 72),
    name: `参考片 ${label}`,
    category: 'video',
    purpose: 'source',
  })
  const frame = configureVideoFrame(env, asset, seed)
  return { group, project, asset, frame }
}

export async function uploadReferenceVideo(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  scenario: ReferenceScenario,
  label: string,
  seed: number,
): Promise<UploadedAsset> {
  const asset = await uploadNewAsset(ctx, scenario.group, scenario.project, {
    fileName: `${label}.mp4`,
    contentType: 'video/mp4',
    bytes: syntheticVideo(seed, 72),
    name: `参考片 ${label}`,
    category: 'video',
    purpose: 'source',
  })
  configureVideoFrame(env, asset, seed + 10)
  return asset
}

export function seedStyleProfile(
  env: ApiHttpTestEnvironment,
  group: SyntheticGroup,
  profileKey: string,
  modelId: string,
): void {
  assert.ok(env.modelsSimulator)
  seedLProfile(env.modelsSimulator, group.namespace, {
    profileKey,
    modelId,
    purpose: 'style.propose',
    parameters: { tone: { type: 'string', default: 'clean', minLength: 1, maxLength: 20 } },
    capabilities: ['style.propose'],
  })
}

export function bodyOf<T = Record<string, unknown>>(response: ApiResponse, status: number): T {
  assert.equal(response.status, status, response.text)
  return response.body as T
}

export function errorCodeOf(response: ApiResponse): string {
  const body = response.body as { code?: unknown }
  return typeof body.code === 'string' ? body.code : ''
}

export function frameSubmissions(env: ApiHttpTestEnvironment): number {
  assert.ok(env.simulator)
  return env.simulator.requests.filter(
    (entry) => entry.method === 'POST' && entry.path === '/v2/media/frame-jobs',
  ).length
}

export function probeSubmissions(env: ApiHttpTestEnvironment): number {
  assert.ok(env.simulator)
  return env.simulator.requests.filter((entry) => entry.method === 'POST' && entry.path === '/v3/media/probe')
    .length
}

export async function addWorkspaceAccount(
  ctx: PermissionContext,
  group: SyntheticGroup,
  email: string,
  role: WorkspaceRole,
): Promise<string> {
  const account = await createActiveAccount(ctx, email, `参考片 ${role}`)
  const invitationId = await inviteMember(ctx, group.account.cookie, group.workspaceId, email, role)
  await acceptInvitation(ctx, account.cookie, invitationId)
  return account.cookie
}
