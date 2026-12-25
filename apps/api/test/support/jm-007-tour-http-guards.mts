import assert from 'node:assert/strict'
import type { JmTaskView } from './jm-http-types.mts'
import { createTask, jmSend } from './jm-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  createTourTask,
  getTourTask,
  optimizeTour,
  saveTour,
  tourHistoryPath,
  tourRows,
  tourTaskBody,
  tourTaskPath,
  type TourBase,
} from './jm-007-tour-http-flow.mts'
import { assertSafeValidation } from './jm-007-tour-http-assert.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'

function invalidSettingsCases(): { settings: unknown; message: string }[] {
  return [
    { settings: null, message: '场景带看设置无效' },
    { settings: [], message: '场景带看设置无效' },
    { settings: 'tour', message: '场景带看设置无效' },
    { settings: { theme: 'space' }, message: '场景带看选项无效：theme' },
    { settings: { style: 'industrial' }, message: '场景带看选项无效：style' },
    { settings: { route: 'random' }, message: '场景带看选项无效：route' },
    { settings: { outfit_policy: 'always' }, message: '场景带看选项无效：outfit_policy' },
    { settings: { product: 'phone' }, message: '场景带看选项无效：product' },
    { settings: { camera: 'drone' }, message: '场景带看选项无效：camera' },
    { settings: { rhythm: 'fast' }, message: '场景带看选项无效：rhythm' },
    { settings: { shot_pacing: 'burst' }, message: '镜头密度无效' },
    { settings: { notes: '字'.repeat(1001) }, message: '产品说明与拍摄要求各最多1000字' },
    { settings: { product_details: '字'.repeat(1001) }, message: '产品说明与拍摄要求各最多1000字' },
    { settings: { extras: 'yes' }, message: '背景人物设置无效' },
  ]
}

async function assertSettingsValidation(base: TourBase): Promise<void> {
  for (const item of invalidSettingsCases()) {
    const created = await createTask(
      base.ctx,
      base.group,
      base.project.id,
      tourTaskBody({ tour_settings: item.settings }),
    )
    assertSafeValidation(created, {
      status: 400,
      code: 'JM_TOUR_OPTIONS_INVALID',
      message: item.message,
    })
  }
}

function invalidPlanCases(rows: Record<string, unknown>[]) {
  return [
    { plan: rows.slice(0, 1), message: '分镜数量与分段不一致' },
    { plan: [null, ...rows.slice(1)], message: '分镜设置无效' },
    { plan: [{ ...rows[0], foo: 'bar' }, rows[1], rows[2]], message: '分镜设置无效' },
    { plan: [{ ...rows[0], area: 'unknown' }, rows[1], rows[2]], message: '请在本段主题中选择区域' },
    {
      plan: [{ ...rows[0], outfit_mode: 'pool_water' }, rows[1], rows[2]],
      message: '本段服装不适用于所选区域，请重新选择',
    },
    {
      plan: [{ ...rows[0], cut_policy: 'multi_area' }, rows[1], rows[2]],
      message: '只有本段路线包含三个及以上实际区域时才允许多区域硬切；两个区域请连续拍摄',
    },
    {
      plan: [{ ...rows[0], cut_policy: 'long_action' }, rows[1], rows[2]],
      message: '请说明需要省略的较长路程，不为改变构图随意硬切',
    },
    {
      plan: [rows[0], rows[1], { ...rows[2], cut_policy: 'long_action', cut_reason: '省略长动作' }],
      message: '结尾需平缓承接并连续收束，请关闭最后一段的段内例外硬切',
    },
    {
      plan: [rows[0], rows[1], { ...rows[2], movement: 'walk', end_area: 'loading' }],
      message: '结尾保持上一段同类站坐姿态，暂不安排跨区长走动；请将最后一段改为留在本区域自然收尾',
    },
    { plan: [rows[0], rows[1], { ...rows[2], ending_pose: 'jump' }], message: '收尾姿态无效' },
  ]
}

async function assertPlanValidation(base: TourBase, taskId: string): Promise<void> {
  const rows = tourRows()
  for (const item of invalidPlanCases(rows)) {
    const response = await saveTour(base, taskId, { expectedVersion: 1, plan: item.plan })
    assertSafeValidation(response, { status: 400, code: 'JM_TOUR_PLAN_INVALID', message: item.message })
  }
  const tamperedRow = await saveTour(base, taskId, {
    expectedVersion: 1,
    plan: [{ ...rows[0], ownerNamespace: 'ns_forged' }, rows[1], rows[2]],
  })
  assertSafeValidation(tamperedRow, { status: 400, code: 'INVALID_JM_INPUT' })
  const tamperedBody = await saveTour(base, taskId, { expectedVersion: 1, ownerNamespace: 'ns_forged' })
  assertSafeValidation(tamperedBody, { status: 400, code: 'INVALID_JM_INPUT' })
  const unchanged = await getTourTask(base, taskId)
  assert.equal(unchanged.version, 1)
}

function readCatalogPath(base: TourBase): string {
  return `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tour/catalog`
}

async function assertAnonymousAndOtherProject(
  base: TourBase,
  taskId: string,
  catalogPath: string,
): Promise<void> {
  const anonymousCatalog = await base.ctx.client.request(catalogPath)
  assert.equal(anonymousCatalog.status, 401)
  assert.equal((anonymousCatalog.body as Record<string, unknown>).code, 'SESSION_REQUIRED')
  const anonymousTour = await base.ctx.client.request(tourTaskPath(base.group, base.project.id, taskId))
  assert.equal(anonymousTour.status, 401)
  const other = await createNamedProject(base.ctx, base.group, 'JM-007 另一项目')
  const paths: ['GET' | 'POST' | 'PUT', string, unknown][] = [
    ['GET', tourTaskPath(base.group, other.id, taskId), undefined],
    ['GET', tourHistoryPath(base.group, other.id, taskId), undefined],
    ['PUT', tourTaskPath(base.group, other.id, taskId), { expectedVersion: 1 }],
    ['POST', `${tourTaskPath(base.group, other.id, taskId)}/optimize`, { expectedVersion: 1 }],
  ]
  for (const [method, path, body] of paths) {
    const response = await jmSend(base.ctx, base.group, method, path, body)
    assertSafeValidation(response, { status: 404, code: 'JM_TASK_NOT_FOUND' })
  }
}

async function assertViewerPermissions(base: TourBase, taskId: string, catalogPath: string): Promise<void> {
  const viewer = await createActiveAccount(
    base.ctx,
    `jm-007-viewer-${Date.now()}@example.test`,
    '带看只读成员',
  )
  const invitationId = await inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(base.ctx, viewer.cookie, invitationId)
  const asViewer = (method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown) =>
    base.ctx.client.request(path, {
      method,
      cookie: viewer.cookie,
      ...(body === undefined ? {} : { body }),
    })
  assert.equal((await asViewer('GET', catalogPath)).status, 200)
  assert.equal((await asViewer('GET', tourTaskPath(base.group, base.project.id, taskId))).status, 200)
  assert.equal((await asViewer('GET', tourHistoryPath(base.group, base.project.id, taskId))).status, 200)
  const viewerSave = await asViewer('PUT', tourTaskPath(base.group, base.project.id, taskId), {
    expectedVersion: 1,
    plan: tourRows(),
  })
  assert.equal(viewerSave.status, 403)
  assert.equal((viewerSave.body as Record<string, unknown>).code, 'ROLE_FORBIDDEN')
  const viewerOptimize = await asViewer(
    'POST',
    `${tourTaskPath(base.group, base.project.id, taskId)}/optimize`,
    { expectedVersion: 1 },
  )
  assert.equal(viewerOptimize.status, 403)
  assert.equal((viewerOptimize.body as Record<string, unknown>).code, 'ROLE_FORBIDDEN')
}

async function assertTourPermissions(base: TourBase, taskId: string): Promise<void> {
  const catalogPath = readCatalogPath(base)
  await assertAnonymousAndOtherProject(base, taskId, catalogPath)
  await assertViewerPermissions(base, taskId, catalogPath)
}

export async function tourValidationPermissionScenario(base: TourBase): Promise<void> {
  await assertSettingsValidation(base)
  const created = await createTourTask(base, { name: '合成校验带看任务' })
  await assertPlanValidation(base, created.id)
  for (const item of invalidSettingsCases().slice(3, 14)) {
    const response = await saveTour(base, created.id, {
      expectedVersion: 1,
      tour_settings: item.settings,
    })
    assertSafeValidation(response, {
      status: 400,
      code: 'JM_TOUR_OPTIONS_INVALID',
      message: item.message,
    })
  }
  const saved = await saveTour(base, created.id, { expectedVersion: 1, plan: tourRows() })
  assert.equal(saved.status, 200, saved.text)
  const savedTask = (saved.body as Record<string, unknown>).task as JmTaskView
  assert.equal(savedTask.version, 2)
  const staleSave = await saveTour(base, created.id, { expectedVersion: 1, plan: tourRows() })
  assertSafeValidation(staleSave, {
    status: 409,
    code: 'JM_TASK_CONFLICT',
    message: '任务已变化，请刷新后重试',
  })
  const staleOptimize = await optimizeTour(base, created.id, 1)
  assertSafeValidation(staleOptimize, {
    status: 409,
    code: 'JM_TASK_CONFLICT',
    message: '任务已变化，请刷新后重试',
  })
  await assertTourPermissions(base, created.id)
}
