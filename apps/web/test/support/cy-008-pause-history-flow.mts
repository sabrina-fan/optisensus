import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import type { EditApprovalWebServices } from './cy-006-edit-approval-web-services.mts'

const LONG = { timeout: 120000 }
const historyScreenshotDir = resolve(root, '.scratch/delivery/evidence/cy-008')

type Services = EditApprovalWebServices

async function historyScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(historyScreenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(historyScreenshotDir, name), fullPage: true })
}

function editApi(services: Services, editId = ''): string {
  const base = `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/edits`
  return editId.length > 0 ? `${base}/${encodeURIComponent(editId)}` : base
}

async function postEditJson(
  services: Services,
  path: string,
  body: unknown,
  expectedStatus = 200,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${editApi(services)}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Cookie: services.cookie,
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  assert.equal(response.status, expectedStatus, text)
  return JSON.parse(text) as Record<string, unknown>
}

async function createSecondHistoryVersion(services: Services): Promise<void> {
  const created = await postEditJson(
    services,
    '',
    { animationSnapshotId: services.snapshotId, proposalId: services.proposalId },
    201,
  )
  const editId = String((created.edit as { editId?: string }).editId)
  assert.match(editId, /\S/u)
  const shots = await postEditJson(services, `/${editId}/approvals`, {
    stage: 'screenshots',
    version: 1,
    slot: 'C',
  })
  assert.equal((shots.edit as { stage?: string }).stage, 'sample')
  const final = await postEditJson(services, `/${editId}/approvals`, {
    stage: 'sample',
    version: 2,
  })
  assert.equal((final.edit as { stage?: string }).stage, 'final')
}

async function assertPausedMutationRejected(services: Services, editId: string): Promise<void> {
  const response = await fetch(`${editApi(services, editId)}/rechoose`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Cookie: services.cookie,
    },
    body: JSON.stringify({ version: 1 }),
  })
  const body = (await response.json()) as { code?: string; message?: string }
  assert.equal(response.status, 409, JSON.stringify(body))
  assert.equal(body.code, 'EDIT_APPROVAL_PAUSED')
  assert.equal(body.message, '任务已暂停，请先继续执行，再提交新的确认或修改。')
}

async function assertEntryCount(page: Page, count: number): Promise<void> {
  await expect(page.getByTestId('history-entry')).toHaveCount(count, LONG)
}

function entryOfVersion(page: Page, version: number): Locator {
  return page.locator(`[data-testid="history-entry"][data-version-no="${version}"]`)
}

async function resumeFromCheckpoint(page: Page): Promise<void> {
  const resumed = page.waitForResponse(
    (response) => response.url().endsWith('/resume') && response.request().method() === 'POST',
    LONG,
  )
  await page.getByTestId('edit-resume-button').click()
  assert.equal((await resumed).status(), 200, '从检查点恢复执行失败')
}

export async function pauseBeforeApprovalAndResume(page: Page, services: Services): Promise<string> {
  const detail = page.getByTestId('edit-detail')
  const editId = (await detail.getAttribute('data-edit-id')) ?? ''
  assert.match(editId, /\S/u)
  await expect(page.getByTestId('edit-pause-panel')).toHaveAttribute('data-paused', 'false')
  await page.getByTestId('edit-pause-slot-select').selectOption('B')
  await page.getByTestId('edit-pause-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已保存暂停检查点', LONG)
  await expect(detail).toHaveAttribute('data-paused', 'true')
  await expect(page.getByTestId('edit-pause-panel')).toHaveAttribute('data-paused', 'true')
  await expect(page.getByTestId('edit-paused-banner')).toContainText('检查点已保存')
  await expect(page.getByTestId('edit-paused-banner')).toContainText('排版 B')
  await expect(page.getByTestId('edit-resume-button')).toBeEnabled()
  await expect(page.getByTestId('edit-select-layout').first()).toBeDisabled()
  await expect(page.getByTestId('edit-rechoose-button')).toBeDisabled()
  await expect(page.getByTestId('edit-approve-sample-button')).toBeDisabled()
  await assertPausedMutationRejected(services, editId)
  await historyScreenshot(page, '01-paused-before-approval.png')

  await resumeFromCheckpoint(page)
  await expect(page.getByTestId('edit-notice')).toContainText(
    '已从检查点继续执行：重新确认截图并生成样片',
    LONG,
  )
  await expect(page.getByTestId('edit-resume-summary')).toContainText('本次渲染 1 次')
  await expect(detail).toHaveAttribute('data-stage', 'sample')
  await expect(detail).toHaveAttribute('data-version', '2')
  await expect(detail).toHaveAttribute('data-paused', 'false')
  await expect(page.getByTestId('edit-locked-summary')).toContainText('排版 B')
  await expect(page.getByTestId('edit-sample-verification')).toHaveAttribute('data-ok', 'true')
  await historyScreenshot(page, '02-resumed-sample.png')
  return editId
}

export async function pauseAfterApprovalAndResume(page: Page, services: Services): Promise<void> {
  const detail = page.getByTestId('edit-detail')
  await expect(page.getByTestId('edit-pause-target-select')).toHaveValue('final')
  await expect(page.getByTestId('edit-pause-slot-select')).toHaveCount(0)
  await page.getByTestId('edit-pause-button').click()
  await expect(page.getByTestId('edit-notice')).toContainText('已保存暂停检查点', LONG)
  await expect(detail).toHaveAttribute('data-paused', 'true')
  await expect(page.getByTestId('edit-paused-banner')).toContainText('样片确认 → 目标成片已生成')
  await expect(page.getByTestId('edit-approve-sample-button')).toBeDisabled()
  await historyScreenshot(page, '03-paused-after-approval.png')

  await resumeFromCheckpoint(page)
  await expect(page.getByTestId('edit-notice')).toContainText('已从检查点继续执行：确认样片并生成成片', LONG)
  await expect(page.getByTestId('edit-resume-summary')).toContainText('本次渲染 1 次')
  await expect(detail).toHaveAttribute('data-stage', 'final')
  await expect(detail).toHaveAttribute('data-version', '3')
  await expect(detail).toHaveAttribute('data-paused', 'false')
  await expect(page.getByTestId('edit-final-artifact')).toHaveAttribute('data-approved-by', services.userId)
  await expect(page.getByTestId('edit-final-verification')).toHaveAttribute('data-ok', 'true')
  await historyScreenshot(page, '04-resumed-final.png')
}

export async function openHistoryAndVerifySearch(page: Page, services: Services): Promise<void> {
  await page.getByTestId('edit-history-link').click()
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/history\?workspaceId=/u)
  await expect(page.getByTestId('project-history-page')).toBeVisible()
  await expect(page.getByTestId('project-history-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('history-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('history-retention-hint')).toContainText('保留 60 天')
  await expect(page.getByTestId('history-retention-hint')).toContainText('满 60 天')
  await createSecondHistoryVersion(services)
  await page.getByTestId('history-search-reset').click()
  await assertEntryCount(page, 2)
  const versions = await page
    .getByTestId('history-entry')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-version-no')))
  assert.deepEqual(versions, ['2', '1'])
  await expect(page.getByTestId('history-total')).toHaveText('2 个版本')
  await historyScreenshot(page, '05-history-versions.png')

  await page.getByTestId('history-version-select').selectOption('1')
  await page.getByTestId('history-search-submit').click()
  await assertEntryCount(page, 1)
  await expect(entryOfVersion(page, 1)).toBeVisible()
  await page.getByTestId('history-version-select').selectOption('2')
  await page.getByTestId('history-search-submit').click()
  await assertEntryCount(page, 1)
  await expect(entryOfVersion(page, 2)).toBeVisible()
  await page.getByTestId('history-search-input').fill('不存在的成片')
  await page.getByTestId('history-version-select').selectOption('')
  await page.getByTestId('history-search-submit').click()
  await expect(page.getByTestId('history-empty')).toBeVisible(LONG)
  await page.getByTestId('history-search-reset').click()
  await assertEntryCount(page, 2)
}

async function videoPlaying(page: Page, entry: Locator): Promise<void> {
  const video = entry.getByTestId('history-preview-video')
  await expect(video).toBeVisible(LONG)
  await expect
    .poll(
      async () =>
        video.evaluate((node) => {
          const element = node as HTMLVideoElement
          return element.readyState
        }),
      LONG,
    )
    .toBeGreaterThanOrEqual(2)
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    await element.play()
  })
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime), { timeout: 15000 })
    .toBeGreaterThan(0.05)
  await video.evaluate((node) => (node as HTMLVideoElement).pause())
}

async function historyOutputOf(services: Services, versionNo: number) {
  const base = `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/history?version=${versionNo}`
  const response = await fetch(base, { headers: { Cookie: services.cookie } })
  const body = (await response.json()) as {
    history?: { entries?: { outputSha256: string; outputBytes: number }[] }
  }
  const entry = body.history?.entries?.[0]
  assert.ok(entry, JSON.stringify(body))
  return entry
}

async function downloadCheck(page: Page, entry: Locator, services: Services): Promise<void> {
  const download = entry.getByTestId('history-download-link')
  const href = (await download.getAttribute('href')) ?? ''
  assert.match(href, /\/api\/workbench\/.*\/history\/access\//u)
  const expiresAt = (await download.getAttribute('data-expires-at')) ?? ''
  assert.ok(Number.isFinite(Date.parse(expiresAt)))
  const fetched = await page.evaluate(async (url) => {
    const response = await fetch(url)
    const bytes = await response.arrayBuffer()
    return {
      status: response.status,
      contentType: response.headers.get('content-type'),
      sha: response.headers.get('x-content-sha256'),
      length: response.headers.get('content-length'),
      expires: response.headers.get('x-history-access-expires-at'),
      cache: response.headers.get('cache-control'),
      bytes: bytes.byteLength,
    }
  }, href)
  assert.equal(fetched.status, 200)
  assert.equal(fetched.contentType, 'video/mp4')
  assert.equal(fetched.cache, 'no-store')
  const output = await historyOutputOf(services, 1)
  assert.equal(fetched.sha, output.outputSha256)
  assert.equal(fetched.bytes, output.outputBytes)
  assert.ok(fetched.length === null || fetched.length === String(output.outputBytes))
  assert.ok(fetched.expires && Number.isFinite(Date.parse(fetched.expires)))
  const grantId = href.split('/').at(-1) ?? ''
  const apiResponse = await fetch(
    `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/projects/${services.projectId}/history/access/${grantId}`,
    { headers: { Cookie: services.cookie } },
  )
  assert.equal(apiResponse.status, 200)
  assert.equal(apiResponse.headers.get('content-length'), String(output.outputBytes))
  assert.equal(apiResponse.headers.get('x-content-sha256'), output.outputSha256)
  assert.equal(apiResponse.headers.get('content-type'), 'video/mp4')
  await apiResponse.arrayBuffer()
}

export async function verifyAccessAndReferences(
  page: Page,
  services: Services,
): Promise<{ oldPreviewUrl: string }> {
  const entry = entryOfVersion(page, 1)
  await entry.getByTestId('history-create-preview').click()
  const access = entry.getByTestId('history-access-panel')
  await expect(access).toHaveAttribute('data-purpose', 'preview', LONG)
  await expect(access.getByTestId('history-access-summary')).toContainText('预览链接已生成')
  await expect(access.getByTestId('history-access-expiry')).toHaveAttribute('data-expires-at', /\d{4}-/u)
  const oldPreviewUrl = (await entry.getByTestId('history-preview-video').getAttribute('src')) ?? ''
  assert.match(oldPreviewUrl, /\/api\/workbench\/.*\/history\/access\//u)
  await videoPlaying(page, entry)
  await historyScreenshot(page, '06-history-preview-link.png')

  await entry.getByTestId('history-create-download').click()
  await expect(access).toHaveAttribute('data-purpose', 'download', LONG)
  await downloadCheck(page, entry, services)
  await historyScreenshot(page, '07-history-download-link.png')

  await entry.getByTestId('history-add-reference').click()
  await expect(page.getByTestId('history-notice')).toContainText('已设为参考并占用对象持有', LONG)
  await expect(entry).toHaveAttribute('data-reference-count', '1')
  await entry.getByTestId('history-add-reference').click()
  await expect(page.getByTestId('history-notice')).toContainText('已复用现有参考引用', LONG)
  await expect(entry).toHaveAttribute('data-reference-count', '1')
  await entry.getByTestId('history-select-entry').click()
  await expect(page.getByTestId('history-detail-panel')).toContainText('V1')
  await expect(page.getByTestId('history-reference-row')).toHaveCount(1)
  await expect(page.getByTestId('history-reference-row')).toHaveAttribute('data-state', 'active')
  await page.getByTestId('history-release-reference').click()
  await expect(page.getByTestId('history-notice')).toContainText('已释放参考引用', LONG)
  await expect(entry).toHaveAttribute('data-reference-count', '0')
  await expect(page.locator('[data-testid="history-reference-row"][data-state="active"]')).toHaveCount(0)
  return { oldPreviewUrl }
}

async function fetchLinkStatus(
  services: Services,
  url: string,
): Promise<{ status: number; code: string | undefined }> {
  const response = await fetch(`${services.webBase}${url}`, {
    headers: { Accept: 'application/json', Cookie: services.cookie },
  })
  const body = (await response.json()) as { code?: string }
  return { status: response.status, code: body.code }
}

export async function verifyDeleteCancelAndConfirm(
  page: Page,
  services: Services,
  oldPreviewUrl: string,
): Promise<void> {
  let recycleRequests = 0
  const listener = (request: { method: () => string; url: () => string }): void => {
    if (request.method() === 'POST' && request.url().endsWith('/recycle')) recycleRequests += 1
  }
  page.on('request', listener)
  const entry = entryOfVersion(page, 1)
  await entry.getByTestId('history-delete-button').click()
  const dialog = page.getByTestId('history-delete-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId('history-delete-confirm-text')).toContainText('从历史成片中删除「')
  await expect(dialog.getByTestId('history-delete-confirm-text')).toContainText(
    '满 60 天后会永久删除该版本的 MP4',
  )
  await historyScreenshot(page, '08-delete-confirm-dialog.png')
  await dialog.getByTestId('history-delete-cancel').click()
  await expect(dialog).toHaveCount(0)
  await expect(entry).toHaveAttribute('data-deleted', 'false')
  assert.equal(recycleRequests, 0, '取消删除不得发起回收请求')

  await entry.getByTestId('history-delete-button').click()
  await page.getByTestId('history-delete-confirm').click()
  await expect(page.getByTestId('history-notice')).toContainText('已移入回收区并撤销旧访问链接', LONG)
  await assertEntryCount(page, 1)
  assert.equal(recycleRequests, 1)
  page.off('request', listener)
  assert.deepEqual(await fetchLinkStatus(services, oldPreviewUrl), {
    status: 410,
    code: 'HISTORY_ACCESS_RECYCLED',
  })
}

export async function verifyDeletedRecycleBinAndRejection(page: Page): Promise<void> {
  await page.getByTestId('history-filter-deleted').click()
  await assertEntryCount(page, 1)
  const entry = entryOfVersion(page, 1)
  await expect(entry).toHaveAttribute('data-deleted', 'true')
  await expect(entry).toHaveAttribute('data-expired', 'false')
  await expect(entry).toHaveAttribute('data-restorable', 'true')
  await expect(entry.getByTestId('history-entry-status')).toHaveText('可恢复')
  await expect(entry.getByTestId('history-entry-expiry')).toContainText('到期')
  await expect(entry.getByTestId('history-restore-button')).toBeEnabled()
  await expect(entry.getByTestId('history-access-panel')).toHaveCount(0)
  await historyScreenshot(page, '09-deleted-recycle-bin.png')

  await entry.getByTestId('history-add-reference').click()
  await expect(page.getByTestId('history-error')).toContainText(
    '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片',
    LONG,
  )
  await expect(page.getByTestId('history-error')).toContainText('HISTORY_DELETED_REFERENCE_FORBIDDEN')
  await expect(entry).toHaveAttribute('data-reference-count', '0')
  await historyScreenshot(page, '10-deleted-reference-rejected.png')
}

export async function verifyRestoreDigestAndRevokedLink(
  page: Page,
  services: Services,
  oldPreviewUrl: string,
): Promise<void> {
  await entryOfVersion(page, 1).getByTestId('history-restore-button').click()
  await expect(page.getByTestId('history-notice')).toContainText('已从回收区恢复该历史成片', LONG)
  const summary = page.getByTestId('history-restore-summary')
  await expect(summary).toBeVisible(LONG)
  await expect(summary).toContainText('比对原片摘要')
  await expect(summary).toContainText('与历史记录一致')
  await expect(page.getByTestId('history-empty')).toBeVisible(LONG)
  await historyScreenshot(page, '11-restored-digest-summary.png')
  assert.deepEqual(await fetchLinkStatus(services, oldPreviewUrl), {
    status: 410,
    code: 'HISTORY_ACCESS_REVOKED',
  })
  await page.getByTestId('history-filter-active').click()
  await assertEntryCount(page, 2)
  await expect(entryOfVersion(page, 1)).toHaveAttribute('data-deleted', 'false')
  await expect(entryOfVersion(page, 1)).toHaveAttribute('data-reference-count', '0')
  await expect(entryOfVersion(page, 2)).toBeVisible()
  const restored = entryOfVersion(page, 1)
  await expect(restored.getByTestId('history-access-panel')).toHaveCount(0)
  await expect(restored.getByTestId('history-entry-expiry')).toContainText('保留期尚未开始')
  await historyScreenshot(page, '12-restored-active-list.png')
  await page.clock.install()
  await restored.getByTestId('history-create-download').click()
  const access = restored.getByTestId('history-access-panel')
  await expect(access).toHaveAttribute('data-purpose', 'download', LONG)
  const expiry = await access.getByTestId('history-access-expiry').getAttribute('data-expires-at')
  assert.ok(expiry)
  const remaining = Date.parse(expiry) - (await page.evaluate(() => Date.now()))
  assert.ok(remaining > 0)
  await page.clock.fastForward(remaining + 1)
  await expect(access).toHaveCount(0)
  await expect(restored.getByTestId('history-create-download')).toBeEnabled()
}
