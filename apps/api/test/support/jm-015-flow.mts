import assert from 'node:assert/strict'
import { databaseAdminUrl } from '@optisensus/database'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp003Simulator } from './mp-003-simulator.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import { applyLibrary, createTask, getTask, jmSend, jmTaskPath, taskBody, taskOf } from './jm-http-flow.mts'
import { createReadyLibrary } from './jm-http-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'
import { getPrompts, savePrompts } from './jm-006-http-fixtures.mts'

export const LINE_A = '今天天气很好，我们一起去公园散步。'
export const LINE_B = '沿湖边慢慢走，回程从木桥旁边经过。'

export type Jm015Base = {
  ctx: PermissionContext
  group: SyntheticGroup
  project: ProjectIdentity
  platform: AssetsPlatformStub
  mediaSimulator: Mp003Simulator
  simulator: Mp005Simulator
  adminUrl: string
}

export async function jm015Base(
  ctx: PermissionContext,
  env: ApiHttpTestEnvironment,
  slug: string,
): Promise<Jm015Base> {
  const group = await createSyntheticGroup(ctx, `jm-015-${slug}`, 'jm')
  const project = await createNamedProject(ctx, group, `JM-015 ${slug} 合成项目`)
  const mediaSimulator = env.simulator
  const simulator = env.modelsSimulator
  assert.ok(mediaSimulator, 'JM-015 测试需要媒体模拟器')
  assert.ok(simulator, 'JM-015 测试需要模型模拟器')
  return {
    ctx,
    group,
    project,
    platform: env.platform,
    mediaSimulator,
    simulator,
    adminUrl: databaseAdminUrl(env.container.adminUrl, env.space.database),
  }
}

export function taskPathOf(base: Jm015Base, taskId: string, suffix = ''): string {
  return `${jmTaskPath(base.group, base.project.id)}/${taskId}${suffix}`
}

export function libraryPathOf(base: Jm015Base, suffix = ''): string {
  return `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/jm/library${suffix}`
}

export async function createParkTask(
  base: Jm015Base,
  overrides: Record<string, unknown> = {},
): Promise<JmTaskView> {
  const locked = typeof overrides.spent === 'number' && overrides.spent !== 0
  const initialSegments = [
    { index: 1, text: LINE_A, duration: 6, status: 'draft', cost: 0, file: null },
    { index: 2, text: LINE_B, duration: 5, status: 'draft', cost: 0, file: null },
  ]
  const created = taskOf(
    await createTask(
      base.ctx,
      base.group,
      base.project.id,
      taskBody({
        name: '合成公园口播',
        script: `${LINE_A}${LINE_B}`,
        scene: '阳光照亮公园入口。',
        speed: 4,
        budget: 300,
        ...(locked ? { segments: initialSegments } : {}),
        ...overrides,
      }),
    ),
    201,
  )
  if (locked) return created
  const saved = await jmSend(base.ctx, base.group, 'PUT', taskPathOf(base, created.id, '/segments'), {
    expectedVersion: created.version,
    segments: [
      { text: LINE_A, duration: 6 },
      { text: LINE_B, duration: 5 },
    ],
  })
  return taskOf(saved, 200)
}

export type LibraryApplied = { task: JmTaskView; libraryId: string; libraryName: string }

export async function applyLibraryTo(base: Jm015Base, taskId: string): Promise<LibraryApplied> {
  const library = await createReadyLibrary(base.ctx, base.group, {
    name: '公园素材模板源',
    seed: 151,
  })
  const applied = taskOf(
    await applyLibrary(base.ctx, base.group, base.project.id, taskId, { libraryId: library.id }),
    200,
  )
  return { task: applied, libraryId: library.id, libraryName: library.name }
}

export function draftPath(base: Jm015Base, taskId: string): string {
  return taskPathOf(base, taskId, '/draft')
}

export function readDraft(base: Jm015Base, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', draftPath(base, taskId))
}

export function saveDraft(base: Jm015Base, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', draftPath(base, taskId), body)
}

export function draftViewOf(response: ApiResponse, status = 200): Record<string, unknown> | null {
  assert.equal(response.status, status, `草稿响应异常: ${response.text}`)
  const body = response.body as { status?: string; draft?: Record<string, unknown> | null }
  assert.equal(body.status, 'ok')
  return body.draft ?? null
}

export function restartTask(base: Jm015Base, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', taskPathOf(base, taskId, '/restart'), body)
}

export function listRounds(base: Jm015Base, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', taskPathOf(base, taskId, '/rounds'))
}

export type RoundHistoryView = {
  round_number: number
  round_key: string
  name: string
  status: string
  archived_at: string
  budget: number
  spent: number
  authorized: boolean
  output: Record<string, unknown> | null
  segments: Record<string, unknown>[]
  downloads: { kind: string; label: string; file_name?: string; segment_index?: number }[]
}

export function roundsViewOf(
  response: ApiResponse,
  status = 200,
): { task_id: string; round_number: number; round_key: string; rounds: RoundHistoryView[] } {
  assert.equal(response.status, status, `轮次历史响应异常: ${response.text}`)
  const body = response.body as {
    status?: string
    task_id: string
    round_number: number
    round_key: string
    rounds: RoundHistoryView[]
  }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.rounds))
  return body
}

export function roundRecord(base: Jm015Base, taskId: string, roundKey: string): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'GET',
    taskPathOf(base, taskId, `/rounds/${encodeURIComponent(roundKey)}/record`),
  )
}

export function roundReadGrant(
  base: Jm015Base,
  taskId: string,
  roundKey: string,
  body: unknown,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    taskPathOf(base, taskId, `/rounds/${encodeURIComponent(roundKey)}/read-grants`),
    body,
  )
}

export function saveAsTemplate(base: Jm015Base, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', taskPathOf(base, taskId, '/save-as-template'), body)
}

export function copyAppearance(base: Jm015Base, taskId: string, body: unknown): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', taskPathOf(base, taskId, '/copy-appearance'), body)
}

export function exportEditScript(base: Jm015Base, taskId: string): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'GET', taskPathOf(base, taskId, '/edit-script'))
}

export async function readTask(base: Jm015Base, taskId: string): Promise<JmTaskView> {
  return taskOf(await getTask(base.ctx, base.group, base.project.id, taskId), 200)
}

export async function promptView(base: Jm015Base, taskId: string): Promise<ApiResponse> {
  return getPrompts(base as never, taskId)
}

export function editPrompt(base: Jm015Base, taskId: string, body: unknown): Promise<ApiResponse> {
  return savePrompts(base as never, taskId, body)
}
