import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import {
  expectNotice,
  loginNarration,
  waitNarrationPage,
  type NarrationTraffic,
} from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { permissionApiRequest, type ApiResult } from './permissions-web-api.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'

export type Jm015Task = Record<string, unknown> & {
  id: string
  version: number
  name: string
  script: string
  segments: Record<string, unknown>[]
  spent: number
  budget: number
  round_number: number
  round_key: string
}

export type Jm015Draft = {
  id: string
  task: string
  round_key: string
  baseline: string
  snapshot: Record<string, unknown>
  pending: boolean
  edited_at: number
  checkpoint: string
}

function jm015TasksBase(services: NarrationWebServices): string {
  return `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks`
}

async function jm015OwnerApi(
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

export async function createJm015Task(
  services: NarrationWebServices,
  input: Record<string, unknown>,
): Promise<Jm015Task> {
  const response = await jm015OwnerApi(services, 'POST', jm015TasksBase(services), {
    name: 'JM-015 合成任务',
    kind: 'narration',
    script: 'JM-015 合成口播文案',
    scene: 'JM-015 合成场景',
    speed: 1,
    ...(input.budget_cny ? {} : { budget: 100 }),
    ...input,
  })
  assert.equal(response.status, 201, `创建 JM-015 任务失败: ${response.text}`)
  return response.body.task as Jm015Task
}

export async function getJm015Task(services: NarrationWebServices, taskId: string): Promise<Jm015Task> {
  const response = await jm015OwnerApi(services, 'GET', `${jm015TasksBase(services)}/${taskId}`)
  assert.equal(response.status, 200, `读取任务失败: ${response.text}`)
  return response.body.task as Jm015Task
}

export async function updateJm015Task(
  services: NarrationWebServices,
  taskId: string,
  input: Record<string, unknown>,
): Promise<Jm015Task> {
  const response = await jm015OwnerApi(services, 'PUT', `${jm015TasksBase(services)}/${taskId}`, input)
  assert.equal(response.status, 200, `更新任务失败: ${response.text}`)
  return response.body.task as Jm015Task
}

export async function applyJm015Library(
  services: NarrationWebServices,
  taskId: string,
  libraryId: string,
): Promise<Jm015Task> {
  const response = await jm015OwnerApi(
    services,
    'POST',
    `${jm015TasksBase(services)}/${taskId}/apply-library`,
    { libraryId },
  )
  assert.equal(response.status, 200, `套用素材库失败: ${response.text}`)
  return response.body.task as Jm015Task
}

export async function getJm015Draft(
  services: NarrationWebServices,
  taskId: string,
): Promise<Jm015Draft | null> {
  const response = await jm015OwnerApi(services, 'GET', `${jm015TasksBase(services)}/${taskId}/draft`)
  assert.equal(response.status, 200, `读取草稿失败: ${response.text}`)
  return (response.body.draft as Jm015Draft | null) ?? null
}

export async function getJm015Prompts(
  services: NarrationWebServices,
  taskId: string,
): Promise<Record<string, unknown>> {
  const response = await jm015OwnerApi(services, 'GET', `${jm015TasksBase(services)}/${taskId}/prompts`)
  assert.equal(response.status, 200, `读取提示词失败: ${response.text}`)
  return response.body
}

export async function getJm015References(
  services: NarrationWebServices,
  taskId: string,
): Promise<Record<string, unknown>> {
  const response = await jm015OwnerApi(services, 'GET', `${jm015TasksBase(services)}/${taskId}/references`)
  assert.equal(response.status, 200, `读取参考素材失败: ${response.text}`)
  return response.body
}

function recordJm015Traffic(page: Page, services: NarrationWebServices): NarrationTraffic {
  const requests: { method: string; url: string }[] = []
  const responses: { url: string; status: number; body: string }[] = []
  const pending: Promise<void>[] = []
  const ignoredOrigins = [services.assetsBase, services.mediaSimulator?.url].filter(
    (value): value is string => typeof value === 'string',
  )
  page.on('request', (request) => {
    requests.push({ method: request.method(), url: request.url() })
  })
  page.on('response', (response) => {
    const url = response.url()
    const origin = new URL(url).origin
    const contentType = (response.headers()['content-type'] ?? '').toLowerCase()
    const readable =
      response.request().method() !== 'OPTIONS' &&
      !ignoredOrigins.includes(origin) &&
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

export async function openJm015Workspace(
  page: Page,
  services: NarrationWebServices,
  canWrite = true,
): Promise<{ blocked: string[]; traffic: NarrationTraffic }> {
  const blocked: string[] = []
  const extras = [services.assetsBase, services.mediaSimulator?.url].filter(
    (value): value is string => typeof value === 'string',
  )
  await blockExternal(page, services.webBase, blocked, extras)
  const traffic = recordJm015Traffic(page, services)
  await loginNarration(page, services, canWrite ? services.email : services.viewerEmail)
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, canWrite)
  return { blocked, traffic }
}

function jm015TaskItem(page: Page, taskId: string): Locator {
  return page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
}

export async function openJm015Task(page: Page, taskId: string): Promise<void> {
  const item = jm015TaskItem(page, taskId)
  await expect(item).toBeVisible()
  await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
}

export function jm015DraftStatus(page: Page): Locator {
  return page.getByTestId('narration-draft-status')
}

export async function waitJm015DraftBackup(
  page: Page,
  taskId: string,
  action: () => Promise<void>,
): Promise<void> {
  const pending = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/jm/tasks/${taskId}/draft`),
    { timeout: 15_000 },
  )
  await action()
  const response = await pending
  expect(response.status(), 'POST draft').toBe(200)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'backed_up')
}

export async function saveJm015Task(page: Page, taskId: string): Promise<void> {
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'PUT', `/jm/tasks/${taskId}`, 200)
}

export async function downloadJm015Json(
  page: Page,
  locator: Locator,
): Promise<{ name: string; data: Record<string, unknown>; text: string }> {
  const [download] = await Promise.all([page.waitForEvent('download'), locator.click()])
  const path = await download.path()
  assert.ok(path, '浏览器下载应落盘')
  const text = await readFile(path, 'utf8')
  return { name: download.suggestedFilename(), text, data: JSON.parse(text) as Record<string, unknown> }
}

export async function downloadJm015Bytes(
  page: Page,
  locator: Locator,
): Promise<{ name: string; bytes: Buffer }> {
  const [download] = await Promise.all([page.waitForEvent('download'), locator.click()])
  const path = await download.path()
  assert.ok(path, '浏览器下载应落盘')
  return { name: download.suggestedFilename(), bytes: await readFile(path) }
}

export function jm015Writes(
  traffic: NarrationTraffic,
  services: NarrationWebServices,
): { method: string; url: string }[] {
  const webOrigin = new URL(services.webBase).origin
  return traffic.requests.filter((request) => {
    const url = new URL(request.url)
    return url.origin === webOrigin && url.pathname.startsWith('/api/workbench/') && request.method !== 'GET'
  })
}

export function assertJm015SafeExport(text: string, services: NarrationWebServices): void {
  for (const forbidden of [
    'platform_version_id',
    'platformVersionId',
    'holder_id',
    'holderId',
    'ownerNamespace',
    'workspaceId',
    'credentialAlias',
    'actorUserId',
    'synthetic-secret-jm-vendor-web',
    'SYNTHETIC_JM_CAPABILITY_SECRET',
    'SYNTHETIC_JM_API_KEY_MARKER',
    'SYNTHETIC_JM_TOKEN_MARKER',
    services.namespace,
    services.ownerUserId,
    services.viewerUserId,
    services.ownerCookie,
    services.viewerCookie,
  ]) {
    expect(text, `导出与记录不得包含敏感字段 ${forbidden}`).not.toContain(forbidden)
  }
}

export { expectNotice }
