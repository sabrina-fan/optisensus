import { expect, type Page } from '@playwright/test'
import { permissionApiRequest, type ApiResult } from './permissions-web-api.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { waitNarrationPage } from './jm-001-narration-web-flow.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'
import { uploadSegmentViaApi, wavBytes } from './jm-013-segment-review-web-flow.mts'

export const TOUR_SCRIPT = [
  '我们先从生产区慢慢走向包装区，一起看看工厂里的日常生产流程和认真工作的同事。',
  '接着来到检验区看看成品，这里每件产品都会认真检查，确认细节后再整齐摆放。',
  '最后在包装区把纸箱整理好，和大家一起完成今天的参观，把成品交给仓库保存。',
].join('')

export const TOUR_LOCKED_MESSAGE = '本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留'

export const TOUR_NO_PENDING_MESSAGE = '没有未生成的片段；已付费片段请预览后再决定是否重新制作'

function projectJmBase(services: NarrationWebServices): string {
  return `/v1/workbench/workspaces/${encodeURIComponent(services.workspaceId)}/workbenches/jm/projects/${encodeURIComponent(services.projectId)}/jm`
}

export function tourTaskApiPath(services: NarrationWebServices, taskId: string): string {
  return `${projectJmBase(services)}/tasks/${encodeURIComponent(taskId)}`
}

export function tourApiPath(services: NarrationWebServices, taskId: string): string {
  return `${tourTaskApiPath(services, taskId)}/tour`
}

export function tourHistoryApiPath(services: NarrationWebServices, taskId: string): string {
  return `${tourApiPath(services, taskId)}/history`
}

async function ownerRequest(
  services: NarrationWebServices,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiResult> {
  return permissionApiRequest(services.apiBase, path, {
    method,
    cookie: services.ownerCookie,
    ...(body === undefined ? {} : { body }),
  })
}

export async function getTourTaskApi(services: NarrationWebServices, taskId: string): Promise<ApiResult> {
  return ownerRequest(services, 'GET', tourTaskApiPath(services, taskId))
}

export async function getTourDetailApi(services: NarrationWebServices, taskId: string): Promise<ApiResult> {
  return ownerRequest(services, 'GET', tourApiPath(services, taskId))
}

export async function getTourHistoryApi(services: NarrationWebServices, taskId: string): Promise<ApiResult> {
  return ownerRequest(services, 'GET', tourHistoryApiPath(services, taskId))
}

export async function saveTourPlanApi(
  services: NarrationWebServices,
  taskId: string,
  body: Record<string, unknown>,
): Promise<ApiResult> {
  return ownerRequest(services, 'PUT', tourApiPath(services, taskId), body)
}

export async function optimizeTourApi(
  services: NarrationWebServices,
  taskId: string,
  expectedVersion: number,
): Promise<ApiResult> {
  return ownerRequest(services, 'POST', `${tourApiPath(services, taskId)}/optimize`, {
    expectedVersion,
  })
}

export async function freezeSegmentViaApi(
  services: NarrationWebServices,
  taskId: string,
  index: number,
): Promise<void> {
  await uploadSegmentViaApi(services, taskId, index, wavBytes(180, 2.4), `合成带看片段-${index + 1}.mp4`)
}

export async function reloadAndOpenTourTask(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  canWrite = true,
): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await waitNarrationPage(page, services, canWrite)
  const item = page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
  await expect(item).toBeVisible()
  const detailLoaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/tour`) &&
      response.status() === 200,
    { timeout: 15_000 },
  )
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  await detailLoaded
  await expect(page.getByTestId('tour-plan-panel')).toBeVisible()
}

export function copyText(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value : ''
}

export function listOf(record: Record<string, unknown>, key: string): number[] {
  const value = record[key]
  return Array.isArray(value) ? value.map(Number) : []
}
