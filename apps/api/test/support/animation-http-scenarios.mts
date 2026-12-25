import type { ApiResponse } from './identity-http-client.mts'
import {
  assertAnimationError,
  createAnimationTarget,
  createAnimationTemplate,
  renderOf,
  requestAnimation,
  snapshotBody,
  snapshotOf,
  uploadAnimationImage,
  type AnimationAssetRef,
  type AnimationRenderView,
  type AnimationSnapshotView,
  type AnimationTarget,
} from './animation-http-flow.mts'
import type { TemplateVersionView } from './template-http-client.mts'

type FlowContext = Parameters<typeof createAnimationTarget>[0]
type TemplateRef = { templateId: string; version: number }
type SnapshotOutput = { width: number; height: number; fps: number; frames: number }

export type AnimationFixture = {
  target: AnimationTarget
  asset: AnimationAssetRef
  template: TemplateVersionView
}

export async function createAnimationFixture(
  ctx: FlowContext,
  label: string,
  title = '合成动画标题',
): Promise<AnimationFixture> {
  const target = await createAnimationTarget(ctx, label)
  const asset = await uploadAnimationImage(ctx, target)
  const template = await createAnimationTemplate(ctx, target.group, title)
  return { target, asset, template }
}

export function projectRequest(
  ctx: FlowContext,
  target: AnimationTarget,
  suffix: string,
  options: { method?: string; cookie?: string | null; body?: unknown } = {},
): Promise<ApiResponse> {
  return requestAnimation(ctx, target.group, target.project.id, suffix, options)
}

export function postSnapshot(
  ctx: FlowContext,
  target: AnimationTarget,
  body: unknown,
  cookie?: string,
): Promise<ApiResponse> {
  return projectRequest(ctx, target, '/snapshots', {
    method: 'POST',
    body,
    ...(cookie === undefined ? {} : { cookie }),
  })
}

export async function createSnapshotFrom(
  ctx: FlowContext,
  target: AnimationTarget,
  asset: AnimationAssetRef,
  template: TemplateRef,
  output?: SnapshotOutput,
): Promise<AnimationSnapshotView> {
  const response = await postSnapshot(ctx, target, snapshotBody(asset, template, output))
  return snapshotOf(response)
}

export async function renderSnapshot(
  ctx: FlowContext,
  target: AnimationTarget,
  snapshotId: string,
  mode: 'preview' | 'final',
): Promise<AnimationRenderView> {
  const action = mode === 'preview' ? 'preview' : 'render'
  const response = await projectRequest(ctx, target, `/snapshots/${snapshotId}/${action}`, {
    method: 'POST',
  })
  return renderOf(response)
}

export function consistencyRequest(
  ctx: FlowContext,
  target: AnimationTarget,
  snapshotId: string,
): Promise<ApiResponse> {
  return projectRequest(ctx, target, `/snapshots/${snapshotId}/consistency`)
}

export function verifyRequest(
  ctx: FlowContext,
  target: AnimationTarget,
  renderId: string,
): Promise<ApiResponse> {
  return projectRequest(ctx, target, `/renders/${renderId}/verify`, { method: 'POST' })
}

export async function expectSnapshotRejected(
  ctx: FlowContext,
  target: AnimationTarget,
  input: { asset: AnimationAssetRef; template: TemplateRef; output?: SnapshotOutput },
  expected: { status: number; code: string },
): Promise<void> {
  const response = await postSnapshot(ctx, target, snapshotBody(input.asset, input.template, input.output))
  assertAnimationError(response, expected.status, expected.code)
}
