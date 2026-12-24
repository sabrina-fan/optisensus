import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { parseImportArchive } from '../../api/src/imports/index.ts'
import {
  canvasArchive,
  canvasArchiveDigests,
  canvasArchiveMedia,
} from '../../api/test/support/canvas-archive-fixture.mts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { createSessionAccount, createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/ic-001-b')
const email = 'web-ic-001b-owner@example.test'

let services: WebServices
let workspaceId: string

async function shot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

async function expectRoundTripDetail(page: Page): Promise<void> {
  const detail = page.getByTestId('canvas-detail')
  await expect(detail).toBeVisible()
  await expect(detail).toHaveAttribute('data-version', '1')
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('6')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('2')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('4')
  await expect(page.getByTestId('canvas-group')).toHaveCount(1)
  await expect(page.getByTestId('canvas-group-members')).toHaveText('video-1,text-1')

  const conn1 = page.locator('[data-testid="canvas-edge"][data-edge-id="conn-1"]')
  await expect(conn1).toHaveAttribute('data-from', 'video-1')
  await expect(conn1).toHaveAttribute('data-to', 'audio-1')
  await expect(conn1).toHaveAttribute('data-from-port', 'out')
  await expect(conn1).toHaveAttribute('data-to-port', 'in')
  const conn2 = page.locator('[data-testid="canvas-edge"][data-edge-id="conn-2"]')
  await expect(conn2).toHaveAttribute('data-from', 'audio-2')
  await expect(conn2).toHaveAttribute('data-to', 'audio-3')
  await expect(conn2).toHaveAttribute('data-reference-order', '0')

  await expect(page.getByTestId('canvas-media-item')).toHaveCount(4)
  for (const media of canvasArchiveMedia) {
    const row = page.locator(`[data-testid="canvas-media-item"][data-storage-key="${media.storageKey}"]`)
    await expect(row).toHaveAttribute('data-sha256', canvasArchiveDigests[media.storageKey] ?? '')
    await expect(row).toHaveAttribute('data-mime-type', media.mimeType)
    await expect(row).toHaveAttribute('data-bytes', String(media.bytes.length))
    await expect(row).toContainText(media.path)
  }
}

async function login(page: Page): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function openCanvasWorkbench(page: Page): Promise<void> {
  await page.goto(`${services.webBase}/ic-001/canvas`, { waitUntil: 'networkidle' })
  const workbench = page.getByTestId('canvas-archive-workbench')
  await expect(workbench).toBeVisible()
  await expect(workbench).toHaveAttribute('data-workspace-id', workspaceId)
  await expect(workbench).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
}

async function submitArchive(page: Page, name: string, buffer: Buffer): Promise<void> {
  await page.getByTestId('archive-file-input').setInputFiles({
    name,
    mimeType: 'application/zip',
    buffer,
  })
  await page.getByTestId('archive-import-button').click()
}

async function exportArchiveBytes(page: Page, originalId: string): Promise<Buffer> {
  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('archive-export-button').click()
  const download = await downloadPromise
  await expect(page.getByTestId('archive-export-status')).toHaveAttribute('data-state', 'success')
  expect(download.suggestedFilename()).toBe(`canvas-${originalId}.zip`)
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  return readFile(downloadPath ?? '')
}

function assertExportedArchive(exportedBytes: Buffer): void {
  const parsedExport = parseImportArchive(exportedBytes, {
    workbench: 'ic',
    fileName: 'web-exported.zip',
  })
  assert.equal(parsedExport.report.ready, true, JSON.stringify(parsedExport.report.findings))
  assert.equal(parsedExport.format.kind, 'infinite-canvas')
  assert.equal(parsedExport.format.version, 3)
  assert.equal(parsedExport.projects.length, 1)
  assert.deepEqual(
    parsedExport.projects[0]?.archiveFiles?.map((file) => [file.storageKey, file.sha256]),
    canvasArchiveMedia.map((media) => [media.storageKey, canvasArchiveDigests[media.storageKey]]),
  )
  const exportedSnapshot = parsedExport.projects[0]?.snapshot as Record<string, unknown>
  assert.equal((exportedSnapshot.nodes as unknown[]).length, 6)
  const exportedConnections = exportedSnapshot.connections as Record<string, unknown>[]
  assert.equal(exportedConnections.length, 2)
  assert.equal(exportedConnections[0]?.fromPortId, 'out')
  assert.equal(exportedConnections[0]?.toPortId, 'in')
  assert.equal(exportedConnections[1]?.referenceOrder, 0)
}

async function verifyReimport(page: Page, originalId: string, exportedBytes: Buffer): Promise<string> {
  await submitArchive(page, 'roundtrip-export.zip', exportedBytes)
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await expectRoundTripDetail(page)
  const reimportedId = (await page.getByTestId('canvas-detail').getAttribute('data-canvas-id')) ?? ''
  expect(reimportedId).toMatch(/^prj_/u)
  expect(reimportedId).not.toBe(originalId)
  await expect(page.getByTestId('canvas-name-input')).toHaveValue('湖边走读 · 裁剪与分组')
  await expect(page.getByTestId('canvas-item')).toHaveCount(2)
  await expect(page.locator(`[data-testid="canvas-item"][data-canvas-id="${reimportedId}"]`)).toHaveAttribute(
    'data-selected',
    'true',
  )
  await shot(page, '02-canvas-archive-reimported.png')
  return reimportedId
}

async function verifyMissingMediaReport(page: Page, reimportedId: string): Promise<void> {
  await submitArchive(page, 'ic-001b-missing-audio-four.zip', canvasArchive({ omit: ['audio:four'] }))
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'error')
  const report = page.getByTestId('archive-report')
  await expect(report).toBeVisible()
  await expect(report).toHaveAttribute('data-ready', 'false')
  await expect(page.locator('[data-testid="report-missing-item"]')).toHaveCount(1)
  const missingItem = page.locator('[data-testid="report-missing-item"]')
  await expect(missingItem).toContainText('projects/legacy/files/audio_four.wav')
  await expect(missingItem).toContainText('member_missing')
  await expect(missingItem).toHaveAttribute('data-expected-path', 'projects/legacy/files/audio_four.wav')
  await expect(page.locator('[data-testid="report-finding"][data-code="MISSING_MEDIA"]')).toHaveCount(1)
  await expect(page.getByTestId('canvas-item')).toHaveCount(2)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', reimportedId)
  await expect(page.getByTestId('canvas-detail')).toBeVisible()
}

async function editAfterFailure(page: Page, reimportedId: string): Promise<void> {
  await page.getByTestId('canvas-name-input').fill('缺失媒体后仍可编辑')
  await page.getByTestId('canvas-rename-button').click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '2')
  await expect(page.locator(`[data-testid="canvas-item"][data-canvas-id="${reimportedId}"]`)).toHaveAttribute(
    'data-version',
    '2',
  )

  await page.getByTestId('canvas-viewport-k').fill('0.5')
  await page.getByTestId('canvas-background-mode').selectOption('dots')
  await page.getByTestId('canvas-save-button').click()
  await expect(page.getByTestId('canvas-action-status')).toContainText('v3')
  await expect(page.getByTestId('canvas-version')).toHaveText('v3')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '3')
  await expect(page.getByTestId('archive-report')).toBeVisible()
  await expect(page.locator('[data-testid="report-missing-item"]')).toContainText(
    'projects/legacy/files/audio_four.wav',
  )
}

async function verifyEditedExport(page: Page): Promise<void> {
  const afterEditDownload = page.waitForEvent('download')
  await page.getByTestId('archive-export-button').click()
  const editedDownload = await afterEditDownload
  await expect(page.getByTestId('archive-export-status')).toHaveAttribute('data-state', 'success')
  const editedPath = await editedDownload.path()
  expect(editedPath).toBeTruthy()
  const editedParsed = parseImportArchive(await readFile(editedPath ?? ''), {
    workbench: 'ic',
    fileName: 'after-edit.zip',
  })
  assert.equal(editedParsed.report.ready, true, JSON.stringify(editedParsed.report.findings))
  const editedSnapshot = editedParsed.projects[0]?.snapshot as Record<string, unknown>
  assert.equal((editedSnapshot.viewport as Record<string, unknown>).k, 0.5)
  assert.equal(editedSnapshot.backgroundMode, 'dots')
  assert.equal((editedSnapshot.nodes as unknown[]).length, 6)
  await shot(page, '03-missing-media-report.png')
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  await mkdir(screenshotDir, { recursive: true })
  services = await startWebServices()
  const account = await createSessionAccount(services.apiBase, email, '合成 IC-001-B 画布网页用户')
  workspaceId = await createWorkspace(services.apiBase, email, 'IC-001-B 画布空间')
  await grantEntitlement(services.apiBase, account.cookie, workspaceId, 'ic')
})

test.afterAll(async () => {
  await services?.close()
})

test('IC-001-B 网页导入导出往返核对并展示缺媒体报告，失败后原项目可继续编辑', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)

  await login(page)
  await openCanvasWorkbench(page)
  // 首次导入定制版 6 节点 / 2 连线 / 4 媒体 v3 归档。
  await submitArchive(page, 'ic-001b-fixture.zip', canvasArchive())
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('archive-report-success')).toBeVisible()
  await expectRoundTripDetail(page)
  const detail = page.getByTestId('canvas-detail')
  const originalId = (await detail.getAttribute('data-canvas-id')) ?? ''
  expect(originalId).toMatch(/^prj_/u)
  await expect(page.getByTestId('canvas-name-input')).toHaveValue('湖边走读 · 裁剪与分组')
  await expect(page.getByTestId('canvas-item')).toHaveCount(1)
  await shot(page, '01-canvas-archive-roundtrip.png')

  // 导出并核对 ZIP 可再次解析，随后在网页再次导入并核对关系、分组与摘要。
  const exportedBytes = await exportArchiveBytes(page, originalId)
  assertExportedArchive(exportedBytes)
  const reimportedId = await verifyReimport(page, originalId, exportedBytes)

  // 缺媒体归档被拒绝并展示报告；列表、选中项目与编辑入口保持可用。
  await verifyMissingMediaReport(page, reimportedId)
  await editAfterFailure(page, reimportedId)
  // 失败后编辑的版本随再次导出写入归档。
  await verifyEditedExport(page)

  expect(blocked).toEqual([])
})
