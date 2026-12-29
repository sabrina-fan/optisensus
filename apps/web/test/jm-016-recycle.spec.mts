import { expect, test, type Locator, type Page } from '@playwright/test'
import { updateMemberRole } from './support/permissions-web-api.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  applyExpiredThenAuthorized,
  assertNoSecretLeak,
  createDraft,
  editAndSave,
  loginNarration,
  openNarrationFromDetail,
  recordNarrationTraffic,
  waitNarrationPage,
} from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.scratch/delivery/evidence/JM-016',
    label: 'JM-016',
    batch: 'jm016web',
    email: 'web-jm-016-owner@example.test',
    viewerEmail: 'web-jm-016-viewer@example.test',
  })
})

test.afterAll(async () => {
  await services?.close()
})

function taskItem(page: Page, taskId: string) {
  return page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
}

function taskDelete(page: Page, taskId: string) {
  return page.locator(`[data-testid="narration-task-delete"][data-task-id="${taskId}"]`)
}

function trashEntry(page: Page, taskId: string) {
  return page.locator(`[data-testid="narration-trash-entry"][data-task-id="${taskId}"]`)
}

function trashToggle(page: Page) {
  return page.getByTestId('narration-trash-toggle')
}

function purgeCheck(page: Page) {
  return page.getByTestId('narration-recycle-confirm').getByRole('checkbox', { name: '确认不再恢复此任务' })
}

async function confirmRecycle(
  page: Page,
  action: 'delete' | 'restore' | 'purge',
  suffix: string,
): Promise<void> {
  const dialog = page.getByTestId('narration-recycle-confirm')
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('data-action', action)
  if (action === 'purge') {
    await expect(purgeCheck(page)).not.toBeChecked()
    await expect(dialog.getByTestId('narration-recycle-confirm-submit')).toBeDisabled()
    await purgeCheck(page).check()
  } else await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await clickAndAwait(page, dialog.getByTestId('narration-recycle-confirm-submit'), 'POST', suffix, 200)
}

async function createAndDeleteDraft(page: Page): Promise<string> {
  await openNarrationFromDetail(page, services)
  const taskId = await createDraft(page)
  await taskDelete(page, taskId).click()
  const dialog = page.getByTestId('narration-recycle-confirm')
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('data-action', 'delete')
  await expect(dialog).toContainText('合成口播任务一')
  await confirmRecycle(page, 'delete', `/jm/tasks/${taskId}/delete`)
  await expect(taskItem(page, taskId)).toHaveCount(0)
  return taskId
}

async function deleteToTrash(page: Page, taskId: string, services: NarrationWebServices): Promise<void> {
  await taskDelete(page, taskId).click()
  const deleteDialog = page.getByTestId('narration-recycle-confirm')
  await expect(deleteDialog).toBeVisible()
  await expect(deleteDialog).toHaveAttribute('data-action', 'delete')
  await expect(deleteDialog).toContainText('合成口播任务一（修订）')
  await services.screenshot(page, '01-delete-confirm.png')
  await deleteDialog.getByTestId('narration-recycle-confirm-cancel').click()
  await expect(deleteDialog).toHaveCount(0)
  await expect(taskItem(page, taskId)).toHaveAttribute('data-version', '3')

  await taskDelete(page, taskId).click()
  await confirmRecycle(page, 'delete', `/jm/tasks/${taskId}/delete`)
  await expect(page.getByTestId('narration-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-notice')).toContainText('已移入回收站')
  await expect(taskItem(page, taskId)).toHaveCount(0)
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  await expect(trashToggle(page)).toContainText('1')

  await trashToggle(page).click()
  await expect(page.getByTestId('narration-trash-panel')).toBeVisible()
  const deletedEntry = trashEntry(page, taskId)
  await expect(deletedEntry).toBeVisible()
  await expect(deletedEntry).toHaveAttribute('data-version', '4')
  await expect(deletedEntry).toContainText('合成口播任务一（修订）')
  await expect(deletedEntry.locator('p').first()).toHaveText(
    /^删除时间 \S+ · 预算 费用待核对 · 已用 费用待核对$/u,
  )
  const trash = await page.request.get(
    services.webBase +
      '/api/workbench/workspaces/' +
      services.workspaceId +
      '/workbenches/jm/projects/' +
      services.projectId +
      '/jm/tasks/trash',
  )
  expect(trash.status()).toBe(200)
  expect(await trash.json()).toMatchObject({
    tasks: [{ id: taskId, summary: { budget: 450_000_000, spent: 0 } }],
  })
  await expect(deletedEntry.locator('[data-testid="narration-trash-trace"]')).toHaveCount(1)
  await expect(
    deletedEntry.locator('[data-testid="narration-trash-trace"][data-action="deleted"]'),
  ).toBeVisible()
  await services.screenshot(page, '02-trash-entry-summary.png')
}

async function restoreFromTrash(page: Page, taskId: string, services: NarrationWebServices): Promise<void> {
  const deletedEntry = trashEntry(page, taskId)
  await deletedEntry.getByTestId('narration-trash-restore').click()
  const restoreDialog = page.getByTestId('narration-recycle-confirm')
  await expect(restoreDialog).toBeVisible()
  await expect(restoreDialog).toHaveAttribute('data-action', 'restore')
  await expect(restoreDialog).toContainText('合成口播任务一（修订）')
  await services.screenshot(page, '03-restore-confirm.png')
  await restoreDialog.getByTestId('narration-recycle-confirm-cancel').click()
  await expect(restoreDialog).toHaveCount(0)
  await expect(deletedEntry).toBeVisible()

  await deletedEntry.getByTestId('narration-trash-restore').click()
  await confirmRecycle(page, 'restore', `/jm/tasks/${taskId}/restore`)
  await expect(page.getByTestId('narration-notice')).toContainText('已恢复')
  await expect(trashEntry(page, taskId)).toHaveCount(0)
  const restored = taskItem(page, taskId)
  await expect(restored).toHaveAttribute('data-version', '5')
  await clickAndAwait(page, restored, 'GET', `/jm/tasks/${taskId}`, 200)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v5')
  await expect(page.getByTestId('narration-task-name')).toHaveValue('合成口播任务一（修订）')
  await expect(page.getByTestId('narration-task-script')).toHaveValue('合成口播文案第二版')
  await expect(page.getByTestId('narration-task-scene')).toHaveValue('合成口播场景第二版')
  await expect(page.getByTestId('narration-task-speed')).toHaveValue('2')
  await expect(page.getByTestId('narration-task-budget')).toHaveValue('450')
  await expect(page.getByTestId('narration-task-library')).toContainText(services.authorizedLibraryName)
  await expect(page.getByTestId('narration-task-media')).toContainText('人物参考.mp4')
  await expect(page.getByTestId('narration-task-media')).toContainText('音色参考.mp3')
  await services.screenshot(page, '04-restored-active.png')
}

async function verifyPurgeFocus(page: Page, taskId: string) {
  const trigger = trashEntry(page, taskId).getByTestId('narration-trash-purge')
  const panel = page.getByTestId('narration-recycle-confirm')
  const cancel = panel.getByTestId('narration-recycle-confirm-cancel')
  for (const [width, height] of [
    [1180, 760],
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', width === 390 ? 'dark' : 'light')
    await trigger.focus()
    const top = await page.evaluate(() => window.scrollY)
    await page.keyboard.press('Enter')
    await expect(panel).toBeInViewport({ ratio: 0.99 })
    await expect(cancel).toBeFocused()
    if (width === 1180) expect(await page.evaluate(() => window.scrollY)).toBe(top)
    await expect(panel.getByText(/永久清理不可恢复/)).toBeInViewport({ ratio: 0.99 })
    await expect(panel.getByTestId('narration-recycle-confirm-submit')).toBeInViewport({ ratio: 0.99 })
    const submit = panel.getByTestId('narration-recycle-confirm-submit')
    const check = purgeCheck(page)
    await expect(check).not.toBeChecked()
    await expect(submit).toBeDisabled()
    await expect(check).toBeInViewport({ ratio: 0.99 })
    await page.screenshot({ path: '../../.cache/jm-016/purge-' + width + '.png' })
    await page.keyboard.press('Shift+Tab')
    await expect(check).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(submit).toBeDisabled()
    await page.keyboard.press('Space')
    await expect(submit).toBeEnabled()
    await page.keyboard.press('Tab')
    await expect(submit).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(cancel).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(panel.getByTestId('narration-recycle-confirm-submit')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(trigger).toBeInViewport()
  }
  await page.setViewportSize({ width: 1180, height: 760 })
}

async function redeleteTraceAndPurge(
  page: Page,
  taskId: string,
  services: NarrationWebServices,
): Promise<void> {
  await taskDelete(page, taskId).click()
  await confirmRecycle(page, 'delete', `/jm/tasks/${taskId}/delete`)
  const reDeleted = trashEntry(page, taskId)
  await expect(reDeleted).toBeVisible()
  await expect(reDeleted).toHaveAttribute('data-version', '6')
  const traces = reDeleted.locator('[data-testid="narration-trash-trace"]')
  await expect(traces).toHaveCount(3)
  await expect(traces.nth(0)).toHaveAttribute('data-action', 'deleted')
  await expect(traces.nth(1)).toHaveAttribute('data-action', 'restored')
  await expect(traces.nth(2)).toHaveAttribute('data-action', 'deleted')
  await services.screenshot(page, '05-trash-trace.png')

  await reDeleted.getByTestId('narration-trash-purge').click()
  const purgeDialog = page.getByTestId('narration-recycle-confirm')
  await expect(purgeDialog).toBeVisible()
  await expect(purgeDialog).toHaveAttribute('data-action', 'purge')
  await expect(purgeDialog).toContainText('永久清理')
  await expect(purgeDialog).toContainText('不可恢复')
  await services.screenshot(page, '06-purge-confirm.png')
  await expect(purgeDialog.getByTestId('narration-recycle-confirm-submit')).toBeDisabled()
  await expect(purgeCheck(page)).not.toBeChecked()
  await purgeCheck(page).check()
  await purgeDialog.getByTestId('narration-recycle-confirm-cancel').click()
  await expect(purgeDialog).toHaveCount(0)
  await expect(reDeleted).toBeVisible()
  await expect(reDeleted.getByTestId('narration-trash-purge')).toBeFocused()
  await verifyPurgeFocus(page, taskId)

  await reDeleted.getByTestId('narration-trash-purge').click()
  await confirmRecycle(page, 'purge', `/jm/tasks/${taskId}/purge`)
  await expect(page.getByTestId('narration-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-notice')).toContainText('永久清理')
  await expect(trashEntry(page, taskId)).toHaveCount(0)
  await expect(page.getByTestId('narration-trash-empty')).toContainText('回收站为空')
  await expect(trashToggle(page)).toBeFocused()
  await services.screenshot(page, '07-purged.png')
}

async function assertPurgedViaApi(taskId: string, services: NarrationWebServices): Promise<void> {
  const base = `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks`
  const headers = { Accept: 'application/json', Cookie: services.ownerCookie }
  const taskResponse = await fetch(`${base}/${taskId}`, { headers })
  expect(taskResponse.status, '永久清理后 API 任务应返回 404').toBe(404)
  const trashResponse = await fetch(`${base}/trash`, { headers })
  expect(trashResponse.status).toBe(200)
  const trashBody = (await trashResponse.json()) as { tasks?: { id: string }[] }
  expect(trashBody.tasks?.some((entry) => entry.id === taskId)).toBe(false)
}

test('任务删除、回收站摘要与追溯、恢复确认、再次删除和永久清理确认保持与 API 一致', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await openNarrationFromDetail(page, services)
  const taskId = await createDraft(page)
  await applyExpiredThenAuthorized(page, services)
  await editAndSave(page, taskId)
  await expect(taskItem(page, taskId)).toHaveAttribute('data-version', '3')

  await deleteToTrash(page, taskId, services)
  await restoreFromTrash(page, taskId, services)
  const purges: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/purge')) purges.push(new URL(r.url()).pathname)
  })
  await redeleteTraceAndPurge(page, taskId, services)
  expect(purges).toHaveLength(1)
  await assertPurgedViaApi(taskId, services)

  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('只读成员看不到活动任务，可在回收站查看删除摘要但不能删除、恢复或清理', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginNarration(page, services)
  const taskId = await createAndDeleteDraft(page)
  await expect(trashToggle(page)).toContainText('1')

  await page.context().clearCookies()
  await loginNarration(page, services, services.viewerEmail)
  const viewerTraffic = recordNarrationTraffic(page)
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, false)
  await expect(page.getByTestId('narration-readonly-note')).toBeVisible()
  await expect(page.getByTestId('narration-task-item')).toHaveCount(0)
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByTestId('narration-task-delete')).toHaveCount(0)
  await trashToggle(page).click()
  await expect(page.getByTestId('narration-trash-panel')).toBeVisible()
  const entry = trashEntry(page, taskId)
  await expect(entry).toBeVisible()
  await expect(entry).toContainText('合成口播任务一')
  await expect(entry.getByTestId('narration-trash-restore')).toBeDisabled()
  await expect(entry.getByTestId('narration-trash-purge')).toBeDisabled()
  await services.screenshot(page, '08-viewer-readonly-trash.png')
  await viewerTraffic.flush()
  const writes = viewerTraffic.requests.filter(
    (request) => request.url.includes('/api/workbench/') && request.method !== 'GET',
  )
  expect(writes).toEqual([])
  await assertNoSecretLeak(page, viewerTraffic, services)
  expect(blocked).toEqual([])
})

async function openPurgeOption(page: Page, panel: Locator, id: string) {
  await trashEntry(page, id).getByTestId('narration-trash-purge').click()
  await expect(panel).toHaveAttribute('data-task-id', id)
  await expect(purgeCheck(page)).not.toBeChecked()
  await expect(panel.getByTestId('narration-recycle-confirm-submit')).toBeDisabled()
  await purgeCheck(page).check()
  await expect(panel.getByTestId('narration-recycle-confirm-submit')).toBeEnabled()
}

async function openViewerTrash(page: Page) {
  await updateMemberRole(
    services.apiBase,
    services.ownerCookie,
    services.workspaceId,
    services.viewerUserId,
    'member',
  )
  await page.context().clearCookies()
  await loginNarration(page, services, services.viewerEmail)
  await page.goto(
    services.webBase +
      '/workbench/jm/projects/' +
      services.projectId +
      '/narration?workspaceId=' +
      services.workspaceId,
  )
  await waitNarrationPage(page, services, true)
  await trashToggle(page).click()
}

test('永久清理确认仅本次有效，切换任务、关闭回收站、失败和降权后不能沿用', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginNarration(page, services)
  const first = await createAndDeleteDraft(page)
  const second = await createDraft(page)
  await taskDelete(page, second).click()
  await confirmRecycle(page, 'delete', '/jm/tasks/' + second + '/delete')
  await openViewerTrash(page)
  const panel = page.getByTestId('narration-recycle-confirm')
  const check = purgeCheck(page)
  const submit = panel.getByTestId('narration-recycle-confirm-submit')
  await openPurgeOption(page, panel, first)
  await openPurgeOption(page, panel, second)
  await trashToggle(page).click()
  await expect(panel).toHaveCount(0)
  await trashToggle(page).click()
  await openPurgeOption(page, panel, first)
  await check.uncheck()
  await expect(submit).toBeDisabled()
  const suffix = '/jm/tasks/' + first + '/purge'
  await page.route(
    '**' + suffix,
    (route) => route.fulfill({ status: 503, json: { code: 'JM_TASK_PURGE_FAILED', message: '清理失败' } }),
    { times: 1 },
  )
  await check.check()
  await clickAndAwait(page, submit, 'POST', suffix, 503)
  await expect(page.getByTestId('narration-notice')).toHaveAttribute('data-tone', 'error')
  await expect(check).not.toBeChecked()
  await expect(submit).toBeDisabled()
  await check.check()
  await updateMemberRole(
    services.apiBase,
    services.ownerCookie,
    services.workspaceId,
    services.viewerUserId,
    'viewer',
  )
  await clickAndAwait(page, submit, 'POST', suffix, 403)
  await expect(check).not.toBeChecked()
  await expect(submit).toBeDisabled()
  await page.reload()
  await waitNarrationPage(page, services, false)
  await trashToggle(page).click()
  await expect(trashEntry(page, first).getByTestId('narration-trash-purge')).toBeDisabled()
  await expect(trashEntry(page, second)).toBeVisible()
  expect(blocked).toEqual([])
})
