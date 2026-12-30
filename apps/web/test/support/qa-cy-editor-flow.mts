import { showCyProject } from './cy-project-list.mts'
import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  assertDownloadMatches,
  downloadExportItem,
  probeRenderedVideo,
  verifyPackageDownload,
  type PackageSourceTask,
} from './editor-delivery-web-verify.mts'
import { readQaEditorExport, sha256Hex, type QaExport } from './qa-cy-media-checks.mts'
import { qaApi, type QaCyServices } from './qa-cy-web-services.mts'

export type QaSubtitleInput = { text: string; from?: number; to?: number }

export type QaEditorInit = {
  width: number
  height: number
  fps: number
  frames: number
  subtitle: QaSubtitleInput
  waitPreview?: boolean
}

export type QaHandoffInput = {
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceAssetId: string
  bookId: string
  projectName: string
  subtitle: string
  width: number
  height: number
  fps: number
  frames: number
}

export async function loginQa(
  page: Page,
  services: Pick<QaCyServices, 'webBase' | 'email' | 'password'>,
): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openQaProjectEditor(
  page: Page,
  services: Pick<QaCyServices, 'webBase' | 'email' | 'password' | 'workspaceId'>,
  projectId: string,
  alreadyLoggedIn = false,
): Promise<void> {
  if (!alreadyLoggedIn) await loginQa(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${projectId}/editor?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('editor-page')).toBeVisible()
  await expect(page.getByTestId('editor-page')).toHaveAttribute('data-project-id', projectId)
  await expect(page.getByTestId('editor-workspace')).toHaveAttribute('data-can-write', 'true')
}

async function waitEditorRevision(page: Page, revision: number): Promise<void> {
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute(
    'data-revision',
    String(revision),
    { timeout: 30000 },
  )
  await expect(page.getByTestId('editor-history-count')).toHaveText(`${revision + 1} 个修订`)
}

async function fillInitFields(page: Page, input: QaEditorInit): Promise<void> {
  await page.getByTestId('editor-init-width').fill(String(input.width))
  await page.getByTestId('editor-init-height').fill(String(input.height))
  await page.getByTestId('editor-init-fps').fill(String(input.fps))
  await page.getByTestId('editor-init-frames').fill(String(input.frames))
}

async function fillInitSubtitle(page: Page, input: QaSubtitleInput): Promise<void> {
  await page.getByTestId('editor-init-subtitle-add').click()
  await page.getByTestId('editor-init-subtitle-from').fill(String(input.from ?? 0))
  await page.getByTestId('editor-init-subtitle-to').fill(String(input.to ?? 12))
  await page.getByTestId('editor-init-subtitle-text').fill(input.text)
}

export async function initQaEditorRevisionZero(page: Page, input: QaEditorInit): Promise<void> {
  await expect(page.getByTestId('editor-setup-panel')).toBeVisible()
  await fillInitFields(page, input)
  await fillInitSubtitle(page, input.subtitle)
  await page.getByTestId('editor-init-submit').click()
  await waitEditorRevision(page, 0)
  if (input.waitPreview === true) {
    await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready', {
      timeout: 45000,
    })
  }
}

async function fillMidFields(page: Page, input: QaHandoffInput): Promise<void> {
  await page.getByTestId('editor-handoff-kind').selectOption('book-draft')
  await page.getByTestId('editor-handoff-source-id').fill(input.sourceId)
  await page.getByTestId('editor-handoff-source-version').fill(String(input.sourceVersion))
  await page.getByTestId('editor-handoff-source-title').fill(input.sourceTitle)
  await expect(page.getByTestId('editor-handoff-source-asset')).toHaveValue(input.sourceAssetId)
  await page.getByTestId('editor-handoff-source-asset').selectOption(input.sourceAssetId)
  await page.getByTestId('editor-handoff-book-id').fill(input.bookId)
  await page.getByTestId('editor-handoff-project-name').fill(input.projectName)
  await page.getByTestId('editor-handoff-subtitle').fill(input.subtitle)
}

async function fillHandoffDims(page: Page, input: QaHandoffInput): Promise<void> {
  await page.getByTestId('editor-handoff-width').fill(String(input.width))
  await page.getByTestId('editor-handoff-height').fill(String(input.height))
  await page.getByTestId('editor-handoff-fps').fill(String(input.fps))
  await page.getByTestId('editor-handoff-frame-count').fill(String(input.frames))
}

export async function submitQaBookHandoff(page: Page, input: QaHandoffInput): Promise<string> {
  await expect(page.getByTestId('editor-handoff-panel')).toBeVisible()
  await fillMidFields(page, input)
  await fillHandoffDims(page, input)
  // 重新上传相同字节产生新版本，不能用工作室原导出号冒认该版本。
  const submit = page.getByTestId('editor-handoff-submit')
  const rejected = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/handoffs'),
  )
  await submit.click()
  const conflict = await rejected
  assert.equal(conflict.status(), 409)
  const reason: unknown = await conflict.json()
  assert.partialDeepStrictEqual(reason, { code: 'HANDOFF_SOURCE_MISSING' })
  await expect(page.getByTestId('editor-handoff-error')).toContainText('源素材缺失或不可访问')
  await expect(page.getByTestId('editor-handoff-item')).toHaveCount(0)
  await expect(page.getByTestId('editor-handoff-notice')).toHaveCount(0)
  await page.getByTestId('editor-handoff-source-id').fill(input.sourceAssetId)
  await submit.click()
  const notice = page.getByTestId('editor-handoff-notice')
  await expect(notice).toBeVisible({ timeout: 30000 })
  await expect(notice).toHaveAttribute('data-reused', 'false')
  await expect(notice).toContainText(`已生成可编辑交接工程「${input.projectName}」`)
  const targetProjectId = await notice
    .getByTestId('editor-handoff-open-target')
    .getAttribute('data-project-id')
  assert.ok(targetProjectId)
  const item = page.locator('[data-testid="editor-handoff-item"]').first()
  await expect(item).toHaveAttribute('data-kind', 'book-draft')
  await expect(page.getByTestId('editor-handoff-item')).toHaveCount(1)
  await expect(item).toHaveAttribute('data-source-id', input.sourceAssetId)
  await expect(item).toHaveAttribute('data-source-version', String(input.sourceVersion))
  await expect(item).toHaveAttribute('data-target-project-id', targetProjectId)
  await expect(item.getByTestId('editor-handoff-book')).toContainText('6 页')
  await expect(page.getByTestId('editor-handoff-error')).toHaveCount(0)
  return targetProjectId
}

export async function verifyQaProjectListed(
  page: Page,
  services: QaCyServices,
  projectId: string,
  name: string,
): Promise<void> {
  const api = await qaApi(
    services,
    'GET',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects`,
  )
  assert.equal(api.status, 200, `项目列表 API 失败: ${api.text}`)
  const listed = (api.body.projects as { id: string }[] | undefined) ?? []
  assert.ok(
    listed.some((project) => project.id === projectId),
    `项目列表 API 缺少交接目标 ${projectId}，现有 ${listed.map((entry) => entry.id).join(',')}`,
  )
  const item = await showCyProject(page, services, projectId)
  await expect(item).toContainText(name)
}

async function setSubtitleRows(page: Page, rows: readonly QaSubtitleInput[]): Promise<void> {
  const inputs = page.getByTestId('editor-draft-subtitle-text')
  for (let index = 0; index < rows.length; index += 1) {
    if ((await inputs.count()) <= index) {
      await page.getByTestId('editor-draft-subtitle-add').click()
    }
    const entry = rows[index]!
    const row = page.getByTestId('editor-draft-subtitle-row').nth(index)
    if (entry.from !== undefined) {
      await row.getByTestId('editor-draft-subtitle-from').fill(String(entry.from))
    }
    if (entry.to !== undefined) {
      await row.getByTestId('editor-draft-subtitle-to').fill(String(entry.to))
    }
    await row.getByTestId('editor-draft-subtitle-text').fill(entry.text)
  }
}

async function addQaReplacement(
  page: Page,
  replacement: { assetId: string; from: number; to: number },
): Promise<void> {
  await page.getByTestId('editor-add-replacement').click()
  const row = page.getByTestId('editor-replacement-row').last()
  await row.getByTestId('editor-replacement-asset').selectOption(replacement.assetId)
  await row.getByTestId('editor-replacement-from').fill(String(replacement.from))
  await row.getByTestId('editor-replacement-to').fill(String(replacement.to))
}

export async function saveQaEditorRevision(
  page: Page,
  input: {
    expectedRevision: number
    subtitles: readonly QaSubtitleInput[]
    replacement?: { assetId: string; from: number; to: number }
    notice?: string
  },
): Promise<void> {
  if (input.replacement !== undefined) await addQaReplacement(page, input.replacement)
  await setSubtitleRows(page, input.subtitles)
  await page.getByTestId('editor-save').click()
  await waitEditorRevision(page, input.expectedRevision)
  await expect(page.getByTestId('editor-notice')).toContainText(
    input.notice ?? `已另存为修订 ${input.expectedRevision}`,
  )
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
}

export async function createQaEditorExport(
  page: Page,
  expected: {
    revision: number
    recordCount: number
  },
): Promise<string> {
  const button = page.getByTestId('editor-export-create')
  await expect(button).toBeEnabled({ timeout: 15000 })
  await button.click()
  await expect(page.getByTestId('editor-export-record')).toHaveCount(expected.recordCount, {
    timeout: 120000,
  })
  const record = page.getByTestId('editor-export-record').first()
  await expect(record).toHaveAttribute('data-revision', String(expected.revision))
  const exportId = await record.getAttribute('data-export-id')
  assert.ok(exportId)
  await expect(record.locator('[data-testid="editor-export-item"][data-status="ready"]')).toHaveCount(3, {
    timeout: 120000,
  })
  await expect(page.getByTestId('editor-export-notice')).toContainText(
    `已生成导出记录（修订 ${expected.revision}）`,
  )
  await expect(page.getByTestId('editor-export-error')).toHaveCount(0)
  return exportId
}

function assertQaExportMatches(
  exported: QaExport,
  kind: 'video' | 'subtitle' | 'project',
  downloaded: { fileName: string; bytes: Buffer },
): void {
  const item = exported.items.find((entry) => entry.kind === kind)
  assert.ok(item && item.status === 'ready')
  assert.equal(downloaded.fileName, item.fileName)
  assert.equal(downloaded.bytes.length, item.byteSize)
  assert.equal(sha256Hex(downloaded.bytes), item.sha256)
}

export async function verifyQaEditorExport(input: {
  page: Page
  services: QaCyServices
  projectId: string
  exportId: string
  revision: number
  subtitles: readonly string[]
  sourceBytes: Buffer
  replacementBytes: Buffer
  probeVideo: boolean
}): Promise<{ zipSha: string; videoSha: string; srtSha: string }> {
  const { page, services, projectId, exportId, revision } = input
  const record = page.locator(`[data-testid="editor-export-record"][data-export-id="${exportId}"]`)
  const exported = await readQaEditorExport(services, projectId, exportId)
  assert.equal(exported.revision, revision)
  assert.equal(exported.id, exportId)
  const video = await downloadExportItem(page, record, 'video')
  assertQaExportMatches(exported, 'video', video)
  if (input.probeVideo) await probeRenderedVideo(video.bytes)
  const subtitle = await downloadExportItem(page, record, 'subtitle')
  assertQaExportMatches(exported, 'subtitle', subtitle)
  for (const text of input.subtitles) assert.ok(subtitle.bytes.toString('utf8').includes(text))
  const project = await downloadExportItem(page, record, 'project')
  assertQaExportMatches(exported, 'project', project)
  await verifyPackageDownload({
    zipBytes: project.bytes,
    revision,
    exportId,
    sourceBytes: input.sourceBytes,
    replacementBytes: input.replacementBytes,
    expectedSubtitle: input.subtitles[0]!,
    sourceTask: undefined as unknown as PackageSourceTask,
  })
  void assertDownloadMatches
  return {
    zipSha: sha256Hex(project.bytes),
    videoSha: sha256Hex(video.bytes),
    srtSha: sha256Hex(subtitle.bytes),
  }
}

export async function readQaEditorState(
  services: QaCyServices,
  projectId: string,
): Promise<Record<string, unknown>> {
  const path = `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${projectId}/editor`
  const response = await qaApi(services, 'GET', path)
  assert.equal(response.status, 200, `读取工程状态失败: ${response.text}`)
  return response.body.editor as Record<string, unknown>
}

export async function reloadQaEditorCheck(
  page: Page,
  input: {
    projectId: string
    expectedRevision: number
    expectedSubtitle: string
    expectedReplacements?: number
  },
): Promise<{ historyCount: number; subtitle: string }> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('editor-page')).toHaveAttribute('data-project-id', input.projectId)
  await waitEditorRevision(page, input.expectedRevision)
  const first = page.getByTestId('editor-draft-subtitle-text').first()
  const subtitle = await first.inputValue()
  assert.ok(subtitle.includes(input.expectedSubtitle), `重开后字幕未保留: ${subtitle}`)
  if (input.expectedReplacements !== undefined) {
    await expect(page.getByTestId('editor-replacement-row')).toHaveCount(input.expectedReplacements)
  }
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
  return { historyCount: input.expectedRevision + 1, subtitle }
}

export async function readQaEditorSubtitles(page: Page): Promise<string[]> {
  return page
    .getByTestId('editor-draft-subtitle-text')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value))
}

export async function currentQaEditorRevision(page: Page): Promise<number> {
  const value = await page.getByTestId('editor-current-revision').getAttribute('data-revision')
  return Number(value)
}
