import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { uploadSegment } from './jm-013-segment-review-fixtures.mts'
import { wavBytes } from './jm-013-segment-review-media.mts'
import { createTask, getTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'

export type TourBase = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  simulator: Mp005Simulator
  platform: AssetsPlatformStub
}

export const TOUR_SEGMENTS = [
  {
    text: '我们先从生产区慢慢走向包装区。一起看看这里的日常流程。',
    duration: 24,
  },
  {
    text: '然后走到检验区看看成品。这里每件产品都会认真检查。',
    duration: 22,
  },
  {
    text: '最后在仓库里整理好纸箱。和大家一起完成今天的参观。',
    duration: 20,
  },
]

export const TOUR_SCRIPT = TOUR_SEGMENTS.map((segment) => segment.text).join('')

export const TOUR_SETTINGS = {
  theme: 'factory',
  style: 'natural',
  route: 'theme',
  outfit_policy: 'base',
  product: 'auto',
  product_details: '',
  camera: 'follow',
  rhythm: 'auto',
  shot_pacing: 'continuous',
  extras: true,
  notes: '',
}

export function tourRows(): Record<string, unknown>[] {
  return [
    { area: 'production', movement: 'stay', ending_pose: 'auto' },
    { area: 'inspection', movement: 'stay', ending_pose: 'auto' },
    { area: 'packing', movement: 'stay', ending_pose: 'auto' },
  ]
}

export function tourTaskBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '合成场景带看任务',
    kind: 'tour',
    script: TOUR_SCRIPT,
    scene: '合成带看场景',
    speed: 4,
    budget: 300,
    segments: TOUR_SEGMENTS.map((segment) => ({ ...segment })),
    tour_settings: { ...TOUR_SETTINGS },
    modelProfileKey: null,
    modelParameters: {},
    ...overrides,
  }
}

export function tourCatalogPath(group: SyntheticGroup, projectId: string): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/jm/tour/catalog`
}

export function tourTaskPath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `${jmTaskPath(group, projectId)}/${taskId}/tour`
}

export function tourHistoryPath(group: SyntheticGroup, projectId: string, taskId: string): string {
  return `${tourTaskPath(group, projectId, taskId)}/history`
}

export async function createTourTask(
  base: TourBase,
  overrides: Record<string, unknown> = {},
): Promise<JmTaskView> {
  return taskOf(await createTask(base.ctx, base.group, base.project.id, tourTaskBody(overrides)), 201)
}

export async function getTourTask(base: TourBase, taskId: string): Promise<JmTaskView> {
  return taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200)
}

export function saveTour(base: TourBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'PUT', tourTaskPath(base.group, base.project.id, taskId), body)
}

export function optimizeTour(base: TourBase, taskId: string, expectedVersion: number): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    `${tourTaskPath(base.group, base.project.id, taskId)}/optimize`,
    { expectedVersion },
  )
}

export function readTour(base: TourBase, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', tourTaskPath(base.group, base.project.id, taskId))
}

export function readHistory(base: TourBase, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', tourHistoryPath(base.group, base.project.id, taskId))
}

export function readCatalog(base: TourBase): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', tourCatalogPath(base.group, base.project.id))
}

export async function freezeSegment(base: TourBase, task: JmTaskView, index: number): Promise<JmTaskView> {
  const bytes = wavBytes(180, 2.4)
  const uploaded = await uploadSegment(
    {
      ctx: base.ctx,
      group: base.group,
      project: base.project,
      task,
      platform: base.platform,
      simulator: base.simulator,
    },
    index,
    bytes,
  )
  assert.equal(uploaded.state?.status, 'ok')
  return getTourTask(base, task.id)
}

export function errorMessage(response: ApiResponse): string {
  const message = (response.body as { message?: unknown }).message
  return typeof message === 'string' ? message : ''
}

export function tourDetailOf(response: ApiResponse, status = 200): Record<string, unknown> {
  assert.equal(response.status, status, `带看响应异常: ${response.text}`)
  const body = response.body as Record<string, unknown>
  assert.equal(body.status, 'ok')
  assert.ok(typeof body.tour === 'object' && body.tour !== null)
  return body.tour as Record<string, unknown>
}

export function snapshotSegments(detail: Record<string, unknown>): Record<string, unknown>[] {
  const snapshot = detail.snapshot as Record<string, unknown> | null
  assert.ok(snapshot && Array.isArray(snapshot.segments))
  return snapshot.segments as Record<string, unknown>[]
}

export function snapshotOf(detail: Record<string, unknown>): Record<string, unknown> {
  const snapshot = detail.snapshot as Record<string, unknown> | null
  assert.ok(snapshot)
  return snapshot
}

export function routeSignatureOf(segment: Record<string, unknown>): Record<string, unknown> {
  const data = (segment.tour as Record<string, unknown> | undefined) ?? {}
  return {
    theme: data.theme,
    area: data.area,
    movement: data.movement,
    end_area: data.end_area,
    cut_policy: data.cut_policy,
    shot_end_area: data.shot_end_area,
    ending_pose: data.ending_pose,
    outfit_mode: data.outfit_mode,
    camera: data.camera,
  }
}

export function jsonOf<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
