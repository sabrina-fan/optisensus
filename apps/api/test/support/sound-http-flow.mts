import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  type FlowContext,
} from './identity-http-fixtures.mts'
import { createActiveAccount } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import { syntheticExternalAudio, syntheticNarratedVideo } from './sound-http-fixtures.mts'
import type { SoundComparisonView, SoundExportView, SoundStateView } from './sound-http-types.mts'

export type SoundTarget = { group: SyntheticGroup; project: ProjectIdentity }
export type SoundAssetRef = {
  assetId: string
  versionId: string
  name: string
  sha256: string
  byteSize: number
}

export type SoundFixture = {
  target: SoundTarget
  source: SoundAssetRef
  audio: SoundAssetRef
  videoAssetId: string
  videoVersionId: string
}

export type {
  SoundShotView,
  SoundActionView,
  SoundCueView,
  SoundSnapshotView,
  SoundMixView,
  SoundExportView,
  SoundSummaryView,
  SoundStateView,
  SoundComparisonView,
} from './sound-http-types.mts'

export function editorPathOf(
  group: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>,
  projectId: string,
  suffix = '',
): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/editor${suffix}`
}

export function soundPathOf(
  group: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>,
  projectId: string,
  suffix = '',
): string {
  return `${editorPathOf(group, projectId, '/sound')}${suffix}`
}

export function soundContextOf(env: ApiHttpTestEnvironment): FlowContext {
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

export async function requestSound(
  ctx: FlowContext,
  group: SyntheticGroup,
  projectId: string,
  suffix: string,
  options: { method?: string; cookie?: string | null; body?: unknown } = {},
): Promise<ApiResponse> {
  const cookie = options.cookie === undefined ? group.account.cookie : options.cookie
  return ctx.client.request(soundPathOf(group, projectId, suffix), {
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(cookie === null ? {} : { cookie }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export function errorCodeOf(response: ApiResponse): string {
  const body = response.body as { code?: unknown }
  assert.equal(typeof body.code, 'string', `错误响应应包含 code: ${response.text}`)
  return body.code as string
}

export function assertSoundError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, `响应状态不符: ${response.text}`)
  assert.equal(errorCodeOf(response), code)
}

export function soundStateOf(response: ApiResponse, status = 200): SoundStateView {
  assert.equal(response.status, status, `音效响应异常: ${response.text}`)
  const body = response.body as { status?: string; sound?: SoundStateView }
  assert.equal(body.status, 'ok')
  assert.ok(body.sound, '响应应包含 sound')
  return body.sound
}

export function soundExportOf(response: ApiResponse, status = 201): SoundExportView {
  assert.equal(response.status, status, `导出响应异常: ${response.text}`)
  const body = response.body as { status?: string; soundExport?: SoundExportView }
  assert.equal(body.status, 'ok')
  assert.ok(body.soundExport, '响应应包含 soundExport')
  return body.soundExport
}

export function comparisonOf(response: ApiResponse): SoundComparisonView {
  assert.equal(response.status, 200, `对比响应异常: ${response.text}`)
  const body = response.body as { status?: string; comparison?: SoundComparisonView }
  assert.equal(body.status, 'ok')
  assert.ok(body.comparison, '响应应包含 comparison')
  return body.comparison
}

export async function createSoundTarget(
  ctx: FlowContext,
  label: string,
  workbench: SyntheticGroup['workbench'] = 'cy',
): Promise<SoundTarget> {
  const group = await createSyntheticGroup(ctx, label, workbench)
  const project = await createNamedProject(ctx, group, `合成音效工程 ${label}`)
  return { group, project }
}

export async function createSoundFixture(ctx: FlowContext, label: string): Promise<SoundFixture> {
  const target = await createSoundTarget(ctx, label)
  const video = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    bytes: syntheticNarratedVideo(),
    name: '合成口播视频',
    category: 'video',
    purpose: 'source',
  })
  const audio = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'external-sfx.wav',
    contentType: 'audio/wav',
    bytes: syntheticExternalAudio(),
    name: '获准合成外部音效',
    category: 'audio',
    purpose: 'reference',
  })
  const init = await ctx.client.request(editorPathOf(target.group, target.project.id, '/init'), {
    method: 'POST',
    cookie: target.group.account.cookie,
    body: {
      source: { assetId: video.asset.id, versionId: video.version.versionId },
      width: 320,
      height: 180,
      fps: 30,
      frameCount: 60,
      subtitles: [],
    },
  })
  assert.equal(init.status, 201, `初始化工程失败: ${init.text}`)
  return {
    target,
    source: {
      assetId: video.asset.id,
      versionId: video.version.versionId,
      name: video.asset.name,
      sha256: video.version.sha256,
      byteSize: video.version.byteSize,
    },
    audio: {
      assetId: audio.asset.id,
      versionId: audio.version.versionId,
      name: audio.asset.name,
      sha256: audio.version.sha256,
      byteSize: audio.version.byteSize,
    },
    videoAssetId: video.asset.id,
    videoVersionId: video.version.versionId,
  }
}

export async function saveSoundRevision(
  ctx: FlowContext,
  target: SoundTarget,
  input: {
    expectedRevision: number
    editorRevision: number
    profile: 'natural' | 'soft' | 'off'
    mutedShots?: number[]
    externalSounds?: {
      actionId: string
      assetId: string
      versionId: string
      source: string
      license: string
      author?: string
    }[]
  },
): Promise<ApiResponse> {
  return requestSound(ctx, target.group, target.project.id, '/revisions', {
    method: 'POST',
    body: {
      expectedRevision: input.expectedRevision,
      editorRevision: input.editorRevision,
      profile: input.profile,
      mutedShots: input.mutedShots ?? [],
      externalSounds: input.externalSounds ?? [],
    },
  })
}

export async function exportSoundRevision(
  ctx: FlowContext,
  target: SoundTarget,
  revision: number,
): Promise<ApiResponse> {
  return requestSound(ctx, target.group, target.project.id, `/revisions/${revision}/exports`, {
    method: 'POST',
    body: {},
  })
}

export async function createSoundViewer(ctx: FlowContext, target: SoundTarget): Promise<string> {
  const account = await createActiveAccount(
    ctx,
    `viewer-${target.group.account.userId}@example.test`,
    '音效只读',
  )
  const invited = await ctx.client.request(`/v1/workspaces/${target.group.workspaceId}/invitations`, {
    method: 'POST',
    cookie: target.group.account.cookie,
    body: { email: account.email, role: 'viewer' },
  })
  assert.equal(invited.status, 201)
  const invitationId = (invited.body as { invitation: { id: string } }).invitation.id
  const accepted = await ctx.client.request(`/v1/invitations/${invitationId}/accept`, {
    method: 'POST',
    cookie: account.cookie,
  })
  assert.equal(accepted.status, 200)
  return account.cookie
}
