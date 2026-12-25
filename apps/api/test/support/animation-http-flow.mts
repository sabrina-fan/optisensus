import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset, type AssetVersionView, type AssetView } from './assets-http-flow.mts'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  type FlowContext,
} from './identity-http-fixtures.mts'
import { fixturePath } from './hypit-fixtures.mts'
import { createActiveAccount } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import {
  createTemplateRecord,
  retireTemplateRecord,
  updateTemplateRecord,
  type TemplateVersionView,
} from './template-http-client.mts'

export type AnimationTarget = { group: SyntheticGroup; project: ProjectIdentity }

export type AnimationAssetRef = { asset: AssetView; version: AssetVersionView }

export type AnimationSnapshotView = {
  snapshotId: string
  snapshotDigest: string
  createdAt: string
  title: string
  effect: string
  engine: string
  recipe: { id: string; version: number; label: string }
  renderTemplate: { id: string; version: number }
  font: { family: string }
  audio: { mode: string }
  input: {
    path: string
    kind: string
    asset: {
      assetId: string
      versionId: string
      name: string
      contentType: string
      fileName: string
      sha256: string
      byteSize: number
    }
  }
  timeline: { width: number; height: number; fps: number; frames: number; durationSeconds: number }
  template: {
    templateId: string
    version: number
    name: string
    kind: string
    snapshotHash: string
    snapshot: Record<string, unknown>
  }
}

export type AnimationVerificationView = {
  ok: boolean
  snapshotDigest: string
  recipeDigest: string
  outputSha256: string
  outputBytes: number
  checks: Record<string, boolean>
  failures: string[]
}

export type AnimationPlaybackView = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type AnimationRenderView = {
  renderId: string
  snapshotId: string
  snapshotDigest: string
  mode: 'preview' | 'final'
  recipeDigest: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  template: { id: string; version: number }
  output: {
    width: number
    height: number
    fps: number
    frames: number
    durationSeconds: number
    videoCodec: string
    pixelFormat: string
    audio: { codec: string; sampleRate: number; channels: number; durationSeconds: number; mode: string }
  }
  manifest: Record<string, unknown>
  verification: AnimationVerificationView
  playback?: AnimationPlaybackView
}

export type AnimationConsistencyView = {
  ok: boolean
  snapshotId: string
  snapshotDigest: string
  recipeDigest: string
  template: { templateId: string; version: number; snapshotHash: string }
  effect: string
  timeline: { width: number; height: number; fps: number; frames: number; durationSeconds: number }
  checks: Record<string, boolean>
  failures: string[]
  preview: { renderId: string; outputSha256: string; outputBytes: number; verificationOk: boolean }
  final: { renderId: string; outputSha256: string; outputBytes: number; verificationOk: boolean }
}

export function animationPath(
  group: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>,
  projectId: string,
  suffix = '',
): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/animations${suffix}`
}

export function animationTemplateSnapshot(
  overrides: {
    recipe?: { id: string; version: number }
    effect?: string
    title?: string
    font?: { family: string }
    audio?: { mode: string }
  } = {},
): Record<string, unknown> {
  return {
    format: 'optisensus.animation-template@1',
    recipe: overrides.recipe ?? { id: 'card-motion', version: 1 },
    effect: overrides.effect ?? 'motion-bar',
    title: overrides.title ?? '合成动画标题',
    font: overrides.font ?? { family: 'Noto Sans CJK SC' },
    audio: overrides.audio ?? { mode: 'silent' },
  }
}

export async function createAnimationTarget(
  ctx: FlowContext,
  label: string,
  workbench: SyntheticGroup['workbench'] = 'cy',
): Promise<AnimationTarget> {
  const group = await createSyntheticGroup(ctx, label, workbench)
  const project = await createNamedProject(ctx, group, `合成动画工程 ${label}`)
  return { group, project }
}

export async function uploadAnimationImage(
  ctx: FlowContext,
  target: AnimationTarget,
  name = '合成动画图片',
): Promise<AnimationAssetRef> {
  const uploaded = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'rounded.png',
    contentType: 'image/png',
    bytes: readFileSync(fixturePath('project/rounded.png')),
    name,
    category: 'image',
    purpose: 'reference',
  })
  return { asset: uploaded.asset, version: uploaded.version }
}

export async function createAnimationTemplate(
  ctx: FlowContext,
  group: SyntheticGroup,
  title = '合成动画标题',
  overrides: Parameters<typeof animationTemplateSnapshot>[0] = {},
): Promise<TemplateVersionView> {
  return createTemplateRecord(ctx, group, {
    kind: 'editing-style',
    name: `动画模板 ${title}`,
    snapshot: animationTemplateSnapshot({ ...overrides, title }),
  })
}

export async function updateAnimationTemplate(
  ctx: FlowContext,
  group: SyntheticGroup,
  input: { templateId: string; expectedVersion: number; snapshot: Record<string, unknown> },
): Promise<TemplateVersionView> {
  return updateTemplateRecord(ctx, group, {
    templateId: input.templateId,
    kind: 'editing-style',
    expectedVersion: input.expectedVersion,
    snapshot: input.snapshot,
  })
}

export async function retireAnimationTemplate(
  ctx: FlowContext,
  group: SyntheticGroup,
  input: { templateId: string; expectedVersion: number },
): Promise<void> {
  await retireTemplateRecord(ctx, group, {
    templateId: input.templateId,
    kind: 'editing-style',
    expectedVersion: input.expectedVersion,
  })
}

export async function requestAnimation(
  ctx: FlowContext,
  group: Pick<SyntheticGroup, 'workspaceId' | 'workbench' | 'account'>,
  projectId: string,
  suffix: string,
  options: { method?: string; cookie?: string | null; body?: unknown } = {},
): Promise<ApiResponse> {
  const cookie = options.cookie === undefined ? group.account.cookie : options.cookie
  return ctx.client.request(animationPath(group, projectId, suffix), {
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(cookie === null ? {} : { cookie }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export function snapshotBody(
  target: AnimationAssetRef,
  template: { templateId: string; version: number },
  output: { width: number; height: number; fps: number; frames: number } = {
    width: 160,
    height: 90,
    fps: 2,
    frames: 2,
  },
): Record<string, unknown> {
  return {
    template: { templateId: template.templateId, version: template.version },
    asset: { assetId: target.asset.id, versionId: target.version.versionId },
    output,
  }
}

const errorOf = (response: ApiResponse): string => {
  const body = response.body as { code?: unknown }
  assert.equal(typeof body.code, 'string', `错误响应应包含 code: ${response.text}`)
  return body.code as string
}

export function assertAnimationError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, `状态码不符: ${response.text}`)
  assert.equal(errorOf(response), code)
  const body = response.body as { message?: unknown }
  assert.equal(typeof body.message, 'string')
}

export function snapshotOf(response: ApiResponse, status = 201): AnimationSnapshotView {
  assert.equal(response.status, status, `快照响应异常: ${response.text}`)
  const body = response.body as { status?: string; snapshot?: AnimationSnapshotView }
  assert.equal(body.status, 'ok')
  assert.ok(body.snapshot, '响应应包含 snapshot')
  return body.snapshot
}

export function snapshotsOf(response: ApiResponse): AnimationSnapshotView[] {
  assert.equal(response.status, 200, `快照列表响应异常: ${response.text}`)
  const body = response.body as { status?: string; snapshots?: AnimationSnapshotView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.snapshots))
  return body.snapshots
}

export function renderOf(response: ApiResponse, status = 201): AnimationRenderView {
  assert.equal(response.status, status, `渲染响应异常: ${response.text}`)
  const body = response.body as { status?: string; render?: AnimationRenderView }
  assert.equal(body.status, 'ok')
  assert.ok(body.render, '响应应包含 render')
  return body.render
}

export function detailOf(response: ApiResponse): {
  snapshot: AnimationSnapshotView
  renders: AnimationRenderView[]
} {
  assert.equal(response.status, 200, `快照详情响应异常: ${response.text}`)
  const body = response.body as {
    status?: string
    snapshot?: AnimationSnapshotView
    renders?: AnimationRenderView[]
  }
  assert.equal(body.status, 'ok')
  assert.ok(body.snapshot)
  assert.ok(Array.isArray(body.renders))
  return { snapshot: body.snapshot, renders: body.renders }
}

export function consistencyOf(response: ApiResponse): AnimationConsistencyView {
  assert.equal(response.status, 200, `一致性响应异常: ${response.text}`)
  const body = response.body as { status?: string; consistency?: AnimationConsistencyView }
  assert.equal(body.status, 'ok')
  assert.ok(body.consistency)
  return body.consistency
}

export function verificationOf(response: ApiResponse): AnimationVerificationView {
  assert.equal(response.status, 200, `结果核对响应异常: ${response.text}`)
  const body = response.body as { status?: string; verification?: AnimationVerificationView }
  assert.equal(body.status, 'ok')
  assert.ok(body.verification)
  return body.verification
}

export function animationContextOf(env: ApiHttpTestEnvironment): FlowContext {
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

export async function createAnimationViewer(ctx: FlowContext, target: AnimationTarget): Promise<string> {
  const account = await createActiveAccount(
    ctx,
    `viewer-${target.group.account.userId}@example.test`,
    '动画只读',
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
