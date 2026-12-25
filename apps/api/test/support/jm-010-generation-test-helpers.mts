import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiResponse } from './identity-http-client.mts'
import type { BudgetView } from './jm-009-http-fixtures.mts'
import { getBudget } from './jm-009-http-fixtures.mts'
import { syntheticPng } from './jm-006-http-fixtures.mts'
import { extractionOf, type ExtractionBody } from './jm-008-reference-http-assert.mts'
import { extractWardrobe, type ReferenceBase } from './jm-008-reference-http-flow.mts'
import {
  REVIEW_BODY,
  confirmSegment,
  reviewSegment,
  setReviewScenarios,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import { wavBytes } from './jm-013-segment-review-media.mts'
import { getTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'
import { JM_GENERATED_AUDIO_SECONDS, jmGeneratedBytes } from './mp-005-simulator-generation.mts'
import type { GenerationAttemptView, GenerationBase, TailFrameView } from './jm-010-generation-types.mts'

export async function currentTask(base: GenerationBase): Promise<JmTaskView> {
  const response = await getTask(base.ctx, base.group, base.project.id, base.task.id)
  const task = taskOf(response, 200)
  base.task = task
  return task
}

export async function readTailFrame(base: GenerationBase): Promise<TailFrameView> {
  const response = await jmSend(
    base.ctx,
    base.group,
    'GET',
    `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/prompts`,
  )
  assert.equal(response.status, 200, `读取提示词状态失败: ${response.text}`)
  return (response.body as { tail_frame: TailFrameView }).tail_frame
}

export async function overridePrompt(
  base: GenerationBase,
  segmentIndex: number,
  text: string,
): Promise<void> {
  const task = await currentTask(base)
  const response = await jmSend(
    base.ctx,
    base.group,
    'PUT',
    `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/prompts`,
    { expectedVersion: task.version, edits: [{ index: segmentIndex, text }] },
  )
  assert.equal(response.status, 200, `保存提示词失败: ${response.text}`)
  await currentTask(base)
}

export function segmentBaseOf(base: GenerationBase): SegmentBase {
  return {
    ctx: base.ctx,
    group: base.group,
    project: base.project,
    task: base.task,
    platform: base.platform,
    simulator: base.models,
  }
}

/** Seed the platform asset version matching a simulator `jm-generated` artifact digest. */
export function seedGeneratedArtifact(base: GenerationBase, attempt: GenerationAttemptView): void {
  assert.ok(attempt.artifact, 'attempt 缺少 artifact')
  const artifact = attempt.artifact
  const versionId = base.platform.seedUnregisteredVersion({
    ownerNamespace: base.group.namespace,
    versionId: artifact.platformVersionId,
    bytes: jmGeneratedBytes(artifact.platformVersionId),
    contentType: artifact.mediaType,
    fileName: `generated-${artifact.platformVersionId}.mp4`,
  })
  assert.equal(versionId, artifact.platformVersionId)
}

export async function reviewAndConfirmGenerated(
  base: GenerationBase,
  segmentIndex: number,
  text: string,
): Promise<void> {
  setReviewScenarios(base.models, text, { durationMs: Math.round(JM_GENERATED_AUDIO_SECONDS * 1000) })
  const segmentBase = segmentBaseOf(base)
  const review = await reviewSegment(segmentBase, segmentIndex, REVIEW_BODY)
  assert.equal(review.status, 200, `复核生成片段失败: ${review.text}`)
  const body = review.body as { status?: string; review?: { status?: string } }
  assert.equal(body.status, 'ok')
  const state = await confirmSegment(segmentBase, segmentIndex)
  assert.equal(state.segments[segmentIndex]?.state, 'confirmed')
}

export async function extractGeneratedTail(
  base: GenerationBase,
  platformVersionId: string,
): Promise<TailFrameView> {
  const digest = createHash('sha256').update(platformVersionId).digest()
  base.media.setFrameFixture(platformVersionId, {
    bytes: syntheticPng(720, 1280, [80 + (digest[0]! % 120), 100 + (digest[1]! % 100), 120]),
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const task = await currentTask(base)
  const response = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/tail-frame`,
    { expectedVersion: task.version },
  )
  assert.equal(response.status, 200, `提取首段尾帧失败: ${response.text}`)
  const body = response.body as { status?: string; tail_frame: TailFrameView }
  assert.equal(body.status, 'ok')
  await currentTask(base)
  return body.tail_frame
}

export async function readBudget(base: GenerationBase): Promise<BudgetView> {
  return (await getBudget(
    { ctx: base.ctx, group: base.group, project: base.project, simulator: base.models },
    base.task.id,
  ).then((response) => {
    assert.equal(response.status, 200, `读取预算失败: ${response.text}`)
    const body = response.body as { status?: string; budget: BudgetView }
    assert.equal(body.status, 'ok')
    return body.budget
  })) as BudgetView
}

export function submitOperations(base: GenerationBase): number {
  return base.models.operations.slice(base.operationOffset).filter((operation) => operation.kind === 'submit')
    .length
}

export function lookupRequests(base: GenerationBase): number {
  return base.models.requests
    .slice(base.requestOffset)
    .filter((request) => request.method === 'GET' && request.path.includes('/v1/models/invocations/lookup'))
    .length
}

export function invocationSubmitBodies(base: GenerationBase): Record<string, unknown>[] {
  return base.models.requests
    .slice(base.requestOffset)
    .filter((request) => request.method === 'POST' && request.path === '/v1/models/invocations')
    .map((request) => request.body as Record<string, unknown>)
}

export function manualSegmentBytes(tag: number): Buffer {
  return wavBytes(180 + (tag % 50), JM_GENERATED_AUDIO_SECONDS)
}

export function assertJmErrorBody(response: ApiResponse, expectedStatus: number, expectedCode: string): void {
  assert.equal(response.status, expectedStatus, `错误状态不符: ${response.text}`)
  const body = response.body as { code?: string; message?: string }
  assert.equal(body.code, expectedCode, `错误码不符: ${response.text}`)
}

export function referenceBaseOf(base: GenerationBase): ReferenceBase {
  return {
    ctx: base.ctx,
    group: base.group,
    project: base.project,
    simulator: base.models,
    mediaSimulator: base.media,
    platform: base.platform,
  }
}

export async function extractTourWardrobe(
  base: GenerationBase,
  platformVersionId: string,
  crop: { x: number; y: number; width: number; height: number } = {
    x: 48,
    y: 220,
    width: 400,
    height: 400,
  },
): Promise<ExtractionBody> {
  base.media.setFrameFixture(platformVersionId, {
    bytes: syntheticPng(496, 864, [120, 150, 180]),
    width: 496,
    height: 864,
    contentType: 'image/png',
  })
  const task = await currentTask(base)
  const response = await extractWardrobe(referenceBaseOf(base), base.task.id, {
    expectedVersion: task.version,
    crop,
  })
  const body = extractionOf(response)
  await currentTask(base)
  return body
}
