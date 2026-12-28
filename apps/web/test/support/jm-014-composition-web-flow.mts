import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page, type Response } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import { permissionApiRequest, type ApiResult } from './permissions-web-api.mts'
import { taskItem } from './jm-013-segment-review-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import type { JmFinalCompositionsState } from '../../lib/jm-final-types.ts'

export const JM014_SCREENSHOT_DIR = resolve(
  root,
  process.env.JM014_PRIVATE_EVIDENCE === '1'
    ? '.cache/jm-watermark/legacy'
    : '.scratch/delivery/evidence/JM-014',
)

export async function jm014Screenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM014_SCREENSHOT_DIR, { recursive: true })
  await page.screenshot({ path: resolve(JM014_SCREENSHOT_DIR, name), fullPage: true })
}

export async function jm014PanelScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM014_SCREENSHOT_DIR, { recursive: true })
  const panel = page.getByTestId('final-composition-panel')
  await panel.scrollIntoViewIfNeeded()
  await panel.screenshot({ path: resolve(JM014_SCREENSHOT_DIR, name) })
}

export async function writeJm014Artifact(name: string, data: Buffer | string): Promise<string> {
  await mkdir(JM014_SCREENSHOT_DIR, { recursive: true })
  const target = resolve(JM014_SCREENSHOT_DIR, name)
  await writeFile(target, data)
  return target
}

function workbenchBase(services: NarrationWebServices): string {
  return `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm`
}

function tasksBase(services: NarrationWebServices): string {
  return `${workbenchBase(services)}/projects/${services.projectId}/jm/tasks`
}

function deliveriesBase(services: NarrationWebServices): string {
  return `${workbenchBase(services)}/projects/${services.projectId}/deliveries`
}

function assetsBasePath(services: NarrationWebServices): string {
  return `${workbenchBase(services)}/projects/${services.projectId}/assets`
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

export async function createCompositionTask(
  services: NarrationWebServices,
  options: { name: string; segments: string[]; kind?: 'narration' | 'tour' },
): Promise<string> {
  const created = await ownerRequest(services, 'POST', tasksBase(services), {
    name: options.name,
    kind: options.kind ?? 'narration',
    script: options.segments.join('\n'),
    scene: 'JM-014 成片合成场景',
    speed: 1,
    budget: 100,
    segments: options.segments.map((text) => ({ text })),
  })
  assert.equal(created.status, 201, `创建合成任务失败: ${created.text}`)
  const task = created.body.task as { id: string }
  return task.id
}

export async function uploadClipViaApi(
  services: NarrationWebServices,
  taskId: string,
  index: number,
  bytes: Buffer,
  fileName: string,
): Promise<void> {
  const base = `${tasksBase(services)}/${taskId}/segments/${index}/uploads`
  const started = await ownerRequest(services, 'POST', base, {
    fileName,
    contentType: 'video/mp4',
    byteSize: bytes.length,
  })
  assert.equal(started.status, 201, `创建片段上传失败: ${started.text}`)
  const upload = started.body.upload as {
    uploadId: string
    partSizeBytes: number
    partCount: number
    uploadGrant: { url: string; method: string }
  }
  for (let partNumber = 1; partNumber <= upload.partCount; partNumber += 1) {
    const offset = (partNumber - 1) * upload.partSizeBytes
    const part = bytes.subarray(offset, offset + upload.partSizeBytes)
    const separator = upload.uploadGrant.url.includes('?') ? '&' : '?'
    const response = await fetch(`${upload.uploadGrant.url}${separator}partNumber=${partNumber}`, {
      method: upload.uploadGrant.method,
      headers: { 'Content-Type': 'video/mp4' },
      body: part as unknown as BodyInit,
    })
    assert.equal(response.status, 200, `上传片段分片 ${partNumber} 失败: ${await response.text()}`)
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const completed = await ownerRequest(services, 'POST', `${base}/${upload.uploadId}/complete`, { sha256 })
  assert.equal(completed.status, 201, `完成片段上传失败: ${completed.text}`)
}

const REVIEW_BODY = {
  modelProfileKey: 'speech-primary',
  modelParameters: { language: 'zh' },
  analysisProfileKey: 'speech-analysis-primary',
}

export async function reviewClipViaApi(
  services: NarrationWebServices,
  taskId: string,
  index: number,
): Promise<void> {
  const response = await ownerRequest(
    services,
    'POST',
    `${tasksBase(services)}/${taskId}/segments/${index}/review`,
    REVIEW_BODY,
  )
  assert.equal(response.status, 200, `片段复核失败: ${response.text}`)
  const body = response.body as { status?: string; review?: { status?: string } | null }
  assert.equal(body.status, 'ok')
}

export async function readTaskVersion(services: NarrationWebServices, taskId: string): Promise<number> {
  const response = await ownerRequest(services, 'GET', `${tasksBase(services)}/${taskId}`)
  assert.equal(response.status, 200, `读取任务失败: ${response.text}`)
  const task = response.body.task as { version: number; spent: number }
  return task.version
}

export async function readTaskSpent(services: NarrationWebServices, taskId: string): Promise<number> {
  const response = await ownerRequest(services, 'GET', `${tasksBase(services)}/${taskId}`)
  assert.equal(response.status, 200, `读取任务失败: ${response.text}`)
  return (response.body.task as { spent: number }).spent
}

export async function composeViaApi(
  services: NarrationWebServices,
  taskId: string,
  expectedVersion: number,
): Promise<{ composition: JmFinalCompositionsState['compositions'][number] }> {
  const response = await ownerRequest(
    services,
    'POST',
    `${tasksBase(services)}/${taskId}/final-compositions`,
    {
      expectedVersion,
      licenseAuthorized: true,
      watermarkErase: false,
    },
  )
  assert.equal(response.status, 201, `API 合成成片失败: ${response.text}`)
  return response.body as { composition: JmFinalCompositionsState['compositions'][number] }
}

export async function readFinalState(
  services: NarrationWebServices,
  taskId: string,
): Promise<JmFinalCompositionsState> {
  const response = await ownerRequest(services, 'GET', `${tasksBase(services)}/${taskId}/final-compositions`)
  assert.equal(response.status, 200, `读取成片状态失败: ${response.text}`)
  const body = response.body as unknown as JmFinalCompositionsState & { status?: string }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.compositions))
  return body
}

export type AssetLite = {
  id: string
  name: string
  category: string
  purpose: string
  currentVersion: { versionId?: string; sha256?: string; contentType?: string } | null
}

export async function readProjectAssets(services: NarrationWebServices): Promise<AssetLite[]> {
  const response = await ownerRequest(services, 'GET', assetsBasePath(services))
  assert.equal(response.status, 200, `读取项目资产失败: ${response.text}`)
  const body = response.body as { status?: string; assets?: AssetLite[] }
  assert.equal(body.status, 'ok')
  return body.assets ?? []
}

export type ArchiveViewLite = {
  id: string
  status: string
  archiveKey: string | null
  manifestSha256: string | null
  items: {
    id: string
    itemKey: string
    kind: string
    fileName: string
    byteSize: number
    sha256: string
    versionId: string | null
  }[]
}

export async function readArchives(services: NarrationWebServices): Promise<{ id: string }[]> {
  const response = await ownerRequest(services, 'GET', deliveriesBase(services))
  assert.equal(response.status, 200, `读取归档列表失败: ${response.text}`)
  const body = response.body as { status?: string; archives?: { id: string }[] }
  assert.equal(body.status, 'ok')
  return body.archives ?? []
}

export async function readArchiveDetail(
  services: NarrationWebServices,
  archiveId: string,
): Promise<ArchiveViewLite> {
  const response = await ownerRequest(services, 'GET', `${deliveriesBase(services)}/${archiveId}`)
  assert.equal(response.status, 200, `读取归档详情失败: ${response.text}`)
  const body = response.body as { status?: string; archive?: ArchiveViewLite }
  assert.equal(body.status, 'ok')
  assert.ok(body.archive)
  return body.archive
}

export async function readArchiveDownloadBytes(
  services: NarrationWebServices,
  archiveId: string,
  itemId: string,
): Promise<Buffer> {
  const granted = await ownerRequest(
    services,
    'POST',
    `${deliveriesBase(services)}/${archiveId}/items/${itemId}/download-grants`,
    {},
  )
  assert.equal(granted.status, 201, `创建归档下载授权失败: ${granted.text}`)
  const grant = granted.body.grant as { url: string; method: string }
  const fetched = await fetch(grant.url, { method: grant.method })
  assert.equal(fetched.status, 200, `下载归档内容失败: ${fetched.status}`)
  return Buffer.from(await fetched.arrayBuffer())
}

export async function openCompositionTask(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<void> {
  const loaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/final-compositions`),
  )
  await taskItem(page, taskId).click()
  const response = await loaded
  expect(response.status()).toBe(200)
  await expect(page.getByTestId('final-composition-panel')).toBeVisible()
  await expect(page.getByTestId('final-composition-loading')).toHaveCount(0)
}

export async function reviewSegmentThroughUi(page: Page, taskId: string, index: number): Promise<void> {
  const waited = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/segments/${index}/review`),
  )
  await page.getByTestId(`segment-review-button-${index}`).click()
  const response = await waited
  expect(response.status(), `第${index + 1}段复核状态`).toBe(200)
}

export async function clickCompose(page: Page, taskId: string): Promise<Response> {
  const waited = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/tasks/${taskId}/final-compositions`),
  )
  await page.getByTestId('final-compose-button').click()
  return waited
}

export async function previewCompositionThroughUi(
  page: Page,
  taskId: string,
  compositionId: string,
): Promise<{ url: string; versionId: string; purpose: string }> {
  const waited = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(
        `/tasks/${taskId}/final-compositions/${compositionId}/read-grants`,
      ),
  )
  await page.getByTestId(`final-preview-button-${compositionId}`).click()
  const response = await waited
  expect(response.status()).toBe(200)
  const body = (await response.json()) as {
    status?: string
    grant?: { url: string; versionId: string; purpose: string }
  }
  expect(body.status).toBe('ok')
  expect(body.grant).toBeTruthy()
  return body.grant!
}

export async function downloadCompositionThroughUi(
  page: Page,
  compositionId: string,
): Promise<{ suggestedFilename: string; bytes: Buffer }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(`final-download-button-${compositionId}`).click(),
  ])
  const path = await download.path()
  assert.ok(path, '浏览器下载应落盘')
  return { suggestedFilename: download.suggestedFilename(), bytes: await readFile(path) }
}

export async function fetchGrantBytes(url: string): Promise<Buffer> {
  const response = await fetch(url)
  assert.equal(response.status, 200, `读取授权内容失败: ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}
