import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import { applyLibrary, createTask, getTask, jmSend, jmTaskPath, taskOf, updateTask } from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import type {
  JmPaceAnalysisView,
  JmPaceMeasurementView,
  JmPaceProfileView,
  JmTaskView,
} from './jm-http-types.mts'

export const SCRIPT_TARGET = '一二三四五六七八九十。甲乙丙丁戊己庚辛壬癸！'
export const SCRIPT_LONG = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉'
  .split('')
  .map((char) => `${char}号口播测试内容文稿。`)
  .join('')

export type CalibrateView = {
  status: 'ok'
  task: JmTaskView
  pace_profile: JmPaceProfileView
  pace_analysis: JmPaceAnalysisView
  measurement: JmPaceMeasurementView
}

export function segmentationBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '均衡分段任务',
    kind: 'narration',
    script: SCRIPT_LONG,
    scene: '合成分段场景',
    speed: 5,
    budget: 300,
    duration_source: 'text',
    expected_seconds: 42,
    modelProfileKey: null,
    modelParameters: {},
    ...overrides,
  }
}

export function legacyLongBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '语速校准任务',
    kind: 'narration',
    script: SCRIPT_LONG,
    scene: '合成校准场景',
    speed: 6.3,
    budget: 300,
    modelProfileKey: null,
    modelParameters: {},
    ...overrides,
  }
}

export async function segmentationBase(
  ctx: PermissionContext,
  simulator: Mp005Simulator,
  slug: string,
): Promise<NarrationBase> {
  const group = await createSyntheticGroup(ctx, `jm-005-${slug}`, 'jm')
  const project = await createNamedProject(ctx, group, `JM-005 ${slug} 合成项目`)
  simulator.seedProfile(group.namespace, {
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    displayName: '合成语音分析模型',
    modelId: 'synthetic-speech-analysis-v1',
    provider: 'http',
    capabilities: ['speech.analyze'],
    parameters: {},
  })
  return { ctx, group, project, simulator }
}

async function createProjectGroup(ctx: PermissionContext, slug: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, `jm-005-${slug}`, 'ic')
}

export async function otherProject(base: NarrationBase): Promise<ProjectIdentity> {
  return createNamedProject(base.ctx, base.group, 'JM-005 另一项目')
}

export async function otherGroup(ctx: PermissionContext): Promise<SyntheticGroup> {
  return createProjectGroup(ctx, 'other-workbench')
}

function actionPath(base: NarrationBase, taskId: string, suffix: string): string {
  return `${jmTaskPath(base.group, base.project.id)}/${taskId}${suffix}`
}

export function createSegTask(base: NarrationBase, body: unknown): Promise<ApiResponse> {
  return createTask(base.ctx, base.group, base.project.id, body)
}

export function planTask(base: NarrationBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', actionPath(base, taskId, '/plan'), body)
}

export function saveSegments(base: NarrationBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'PUT', actionPath(base, taskId, '/segments'), body)
}

export function calibrateTask(base: NarrationBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', actionPath(base, taskId, '/calibrate'), body)
}

export function listMeasurements(base: NarrationBase, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', actionPath(base, taskId, '/pace-measurements'))
}

export function getTaskOf(base: NarrationBase, taskId: string): Promise<ApiResponse> {
  return getTask(base.ctx, base.group, base.project.id, taskId)
}

export function updateTaskOf(base: NarrationBase, taskId: string, body: unknown): Promise<ApiResponse> {
  return updateTask(base.ctx, base.group, base.project.id, taskId, body)
}

export async function applyReadyLibrary(
  base: NarrationBase,
  taskId: string,
  seed: number,
): Promise<JmTaskView> {
  const library = await createReadyLibrary(base.ctx, base.group, {
    name: '合成音色与人物素材',
    seed,
  })
  const applied = await applyLibrary(base.ctx, base.group, base.project.id, taskId, {
    libraryId: library.id,
  })
  return taskOf(applied, 200)
}

export function calibrateOf(response: ApiResponse, status = 200): CalibrateView {
  assert.equal(response.status, status, `校准响应异常: ${response.text}`)
  const body = response.body as CalibrateView
  assert.equal(body.status, 'ok')
  assert.ok(body.task && body.pace_profile && body.pace_analysis && body.measurement)
  return body
}

export function measurementsOf(response: ApiResponse): JmPaceMeasurementView[] {
  assert.equal(response.status, 200, `语速记录响应异常: ${response.text}`)
  const body = response.body as { status?: string; measurements?: JmPaceMeasurementView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.measurements))
  return body.measurements
}
