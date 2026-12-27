import { expect, type Locator, type Page, type Response } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import {
  expectNotice,
  loginNarration,
  waitNarrationPage,
  type NarrationTraffic,
} from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'
import { TOUR_SCRIPT } from './jm-007-tour-web-flow.mts'

export const SOURCE_TASK_NAME = 'JM-008 合成参考带看任务'
export const COPY_TASK_NAME = '白色毛衣换装版'
export const PROMPT_OVERRIDE = '带看第一段自定义提示词：从生产区开始慢慢走'

export const PERSON_CROP = { x: '110', y: '224', width: '500', height: '800' }
export const PERSON_TRIM = { start: '1', duration: '4' }
export const PRODUCT_IMAGE_CROP = { x: '100', y: '50', width: '200', height: '240' }
export const PRODUCT_VIDEO_CROP = { x: '0', y: '0', width: '320', height: '320' }
export const PRODUCT_VIDEO_TRIM = { start: '0.5', duration: '2.5' }
export const WARDROBE_BAD_CROP = { x: '0', y: '0', width: '90', height: '100' }
export const WARDROBE_CROP = { x: '20', y: '20', width: '300', height: '300' }
export const EXTRACT_CROP_A = { x: '160', y: '320', width: '400', height: '400' }
export const EXTRACT_CROP_LOW = { x: '120', y: '280', width: '440', height: '440' }
export const EXTRACT_CROP_CHANGED = { x: '200', y: '300', width: '320', height: '320' }

export function recordReferenceTraffic(page: Page, services: NarrationWebServices): NarrationTraffic {
  const requests: { method: string; url: string }[] = []
  const responses: { url: string; status: number; body: string }[] = []
  const pending: Promise<void>[] = []
  page.on('request', (request) => {
    requests.push({ method: request.method(), url: request.url() })
  })
  page.on('response', (response) => {
    const method = response.request().method()
    const url = response.url()
    const contentType = (response.headers()['content-type'] ?? '').toLowerCase()
    const readable =
      method !== 'OPTIONS' &&
      !url.startsWith(services.assetsBase) &&
      (contentType.includes('json') || contentType.includes('text') || contentType.includes('html'))
    if (!readable) return
    pending.push(
      response
        .text()
        .then((body) => {
          responses.push({ url, status: response.status(), body })
        })
        .catch(() => undefined),
    )
  })
  return {
    requests,
    responses,
    flush: async () => {
      await Promise.allSettled(pending)
    },
    adminRequests: () =>
      requests.filter((request) => new URL(request.url).pathname.includes('/models/admin')),
    allText: () => responses.map((response) => response.body).join('\n'),
  }
}

export async function openNarration(
  page: Page,
  services: NarrationWebServices,
  canWrite = true,
): Promise<{ blocked: string[]; traffic: NarrationTraffic }> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordReferenceTraffic(page, services)
  await loginNarration(page, services, canWrite ? services.email : services.viewerEmail)
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, canWrite)
  return { blocked, traffic }
}

export async function clickAndConfirm(input: {
  page: Page
  locator: Locator
  method: string
  suffix: string
  status: number
  timeout?: number
}): Promise<Response> {
  const pending = input.page.waitForResponse(
    (response) =>
      response.request().method() === input.method && new URL(response.url()).pathname.endsWith(input.suffix),
    { timeout: input.timeout ?? 90_000 },
  )
  await input.locator.click()
  const response = await pending
  expect(response.status(), `${input.method} ${input.suffix}`).toBe(input.status)
  return response
}

export function asObject(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} 应为对象`)
  }
  return value as Record<string, unknown>
}

export function textOf(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value : ''
}

export function numberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.map(Number) : []
}

export async function clickTaskItem(page: Page, taskId: string): Promise<void> {
  const item = page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
  await expect(item).toBeVisible()
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
}

export async function createTourWithOutfits(page: Page): Promise<string> {
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-kind').selectOption('tour')
  await expect(page.getByTestId('tour-settings-panel')).toBeVisible()
  await page.getByTestId('tour-style').selectOption('urban')
  await page.getByTestId('tour-shot-pacing').selectOption('continuous')
  await page.getByTestId('tour-product-details').fill('合成宠物床产品说明')
  await page.getByTestId('tour-notes').fill('合成带看拍摄要求')
  await page.getByTestId('narration-task-name').fill(SOURCE_TASK_NAME)
  await page.getByTestId('narration-task-script').fill(TOUR_SCRIPT)
  await page.getByTestId('narration-task-scene').fill('合成带看场景')
  await page.getByTestId('narration-task-speed').fill('2')
  await page.getByTestId('narration-task-budget').fill('300')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  const item = page.getByTestId('narration-task-item').first()
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()

  await clickAndAwait(page, page.getByTestId('narration-plan'), 'POST', '/plan', 200)
  await expectNotice(page, 'ok', '已按目标时长完成均衡分段（v2）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await expect(page.getByTestId('tour-segment-card-2')).toBeVisible()

  await page.getByTestId('tour-plan-outfit-0').selectOption('base')
  await page.getByTestId('tour-plan-outfit-1').selectOption('base')
  await page.getByTestId('tour-plan-outfit-2').selectOption('custom')
  await page.getByTestId('tour-plan-outfit-custom-2').fill('红色连衣裙')
  await page.getByTestId('tour-plan-notes-0').fill('合成参考流程起点')
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', `/jm/tasks/${taskId}/tour`, 200)
  await expectNotice(page, 'ok', '带看路线已保存（v3）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('未绑定')
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('未绑定')
  await expect(page.getByTestId('jm-ref-wardrobe-status')).toHaveText('未绑定')
  await expect(page.getByTestId('jm-wardrobe-status')).toHaveText('待提取首段上衣')
  await expect(page.getByTestId('jm-wardrobe-source')).toHaveText('尚未绑定首段视频')
  await expect(page.getByTestId('jm-wardrobe-extract')).toBeDisabled()
  return taskId ?? ''
}

export async function fillCrop(
  page: Page,
  prefix: string,
  draft: { x: string; y: string; width: string; height: string },
): Promise<void> {
  await page.getByTestId(`${prefix}-crop-x`).fill(draft.x)
  await page.getByTestId(`${prefix}-crop-y`).fill(draft.y)
  await page.getByTestId(`${prefix}-crop-width`).fill(draft.width)
  await page.getByTestId(`${prefix}-crop-height`).fill(draft.height)
}

export type UploadFile = { name: string; mimeType: string; buffer: Buffer }

export async function uploadReference(
  page: Page,
  role: 'person' | 'product' | 'wardrobe' | 'scene_image',
  file: UploadFile,
  expectedStatus = 200,
): Promise<void> {
  await page.getByTestId(`jm-ref-${role}-input`).setInputFiles(file)
  await expect(page.getByTestId(`jm-ref-${role}-file`)).toBeVisible()
  await clickAndConfirm({
    page,
    locator: page.getByTestId(`jm-ref-${role}-upload`),
    method: 'POST',
    suffix: '/complete',
    status: expectedStatus,
  })
}
