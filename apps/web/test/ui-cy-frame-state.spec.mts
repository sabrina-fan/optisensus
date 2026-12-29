import assert from 'node:assert/strict'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startFrameStudioWebServices } from './support/frame-studio-web-services.mts'
import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  removeMember,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  addCookieHeader,
  captureMatrix,
  STAGE,
  verifyProjectNavigationFocus,
} from './ui-cy-frame-state-support.mts'

test.describe.configure({ mode: 'serial' })
test.setTimeout(300000)

async function apiJson(
  url: string,
  cookie: string,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      Cookie: cookie,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  assert.ok(response.ok, `${method} ${url} failed (${response.status}): ${text}`)
  return JSON.parse(text) as Record<string, unknown>
}

async function createApprovedHistory(
  services: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
): Promise<string> {
  const editsBase =
    services.apiBase +
    '/v1/workbench/workspaces/' +
    services.workspaceId +
    '/workbenches/cy/projects/' +
    services.projectId +
    '/edits'
  const created = await apiJson(editsBase, services.cookie, 'POST', {
    animationSnapshotId: services.snapshotId,
    proposalId: services.proposalId,
  })
  const edit = created.edit as { editId: string; version?: number } | undefined
  assert.ok(edit?.editId, '合成审批流缺少 editId')
  const approval = await apiJson(`${editsBase}/${edit.editId}/approvals`, services.cookie, 'POST', {
    stage: 'screenshots',
    version: 1,
    slot: 'C',
  })
  const updated = approval.edit as { version?: number } | undefined
  await apiJson(`${editsBase}/${edit.editId}/approvals`, services.cookie, 'POST', {
    stage: 'sample',
    version: updated?.version ?? 2,
  })
  return edit.editId
}

async function verifyFrameStudioWritePages(
  page: Page,
  services: Awaited<ReturnType<typeof startFrameStudioWebServices>>,
) {
  const projectUrl =
    services.webBase +
    '/workbench/cy/projects/' +
    services.project.id +
    '/frame-jobs?workspaceId=' +
    services.workspaceId
  await page.goto(projectUrl)
  await expect(page.getByTestId('frame-jobs-page')).toBeVisible()
  await expect(page.getByTestId('frame-history-empty')).toBeVisible()
  await captureMatrix(page, 'frame-jobs')
  const recover = page.getByTestId('frame-recover-input')
  await recover.focus()
  await recover.fill('tsk_missing')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('frame-action-error')).toBeVisible()
  await expect(recover).toBeFocused()
  await captureMatrix(page, 'frame-jobs-error', { widths: [820] })

  await page.goto(projectUrl + '&studio=1')
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  await expect(page.getByTestId('studio-history-empty')).toBeVisible()
  await verifyProjectNavigationFocus(page)
  await captureMatrix(page, 'frame-studio')

  const listMatcher = (url: URL) =>
    url.origin === services.webBase &&
    url.pathname.startsWith('/api/') &&
    url.pathname.endsWith('/frame-jobs') &&
    url.search === ''
  await page.route(listMatcher, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await expect(page.getByTestId('studio-error')).toBeVisible()
  await captureMatrix(page, 'frame-studio-error', { widths: [820] })
  await page.unroute(listMatcher)
}

async function verifyFrameStudioReadonlyPage(
  page: Page,
  services: Awaited<ReturnType<typeof startFrameStudioWebServices>>,
) {
  const projectUrl =
    services.webBase +
    '/workbench/cy/projects/' +
    services.project.id +
    '/frame-jobs?workspaceId=' +
    services.workspaceId
  const viewerEmail = `frame-state-viewer-${STAGE}@example.test`
  const viewer = await createSessionAccount(services.apiBase, viewerEmail, '状态重构只读成员')
  const invitation = await inviteMember(
    services.apiBase,
    services.account.cookie,
    services.workspaceId,
    viewerEmail,
    'viewer',
  )
  await acceptInvitation(services.apiBase, viewer.cookie, invitation)
  await addCookieHeader(page, viewer.cookie, services.webBase)
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/frame-jobs')) {
      writes.push(request.method() + ' ' + new URL(request.url()).pathname)
    }
  })
  await page.goto(projectUrl)
  await expect(page.getByTestId('frame-jobs-page')).toHaveAttribute('data-can-write', 'false')
  await page.goto(projectUrl + '&studio=1')
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  await expect(page.getByTestId('frame-jobs-page')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('studio-history-panel')).toContainText('只读')
  await removeMember(services.apiBase, services.account.cookie, services.workspaceId, viewer.userId)
  await page.reload()
  await expect(page.getByTestId('frame-jobs-denied')).toBeVisible()
  expect(writes).toEqual([])
}

test('修前修后对照：取帧任务与取帧批注正式入口矩阵、异常态、焦点及只读撤权', async ({ page }) => {
  const services = await startFrameStudioWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, services.webBase, blocked)
    await loginBrowserAccount(page, services.webBase, services.account.email)
    await verifyFrameStudioWritePages(page, services)
    await verifyFrameStudioReadonlyPage(page, services)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function verifyEditApprovalPage(
  page: Page,
  services: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
) {
  const editUrl =
    services.webBase +
    '/workbench/cy/projects/' +
    services.projectId +
    '/edit-approvals?workspaceId=' +
    services.workspaceId
  await page.goto(editUrl)
  await expect(page.getByTestId('edit-approvals-page')).toBeVisible()
  await expect(page.getByTestId('edit-create-button')).toBeEnabled()
  await verifyProjectNavigationFocus(page)
  await captureMatrix(page, 'edit-approvals')

  const optionsMatcher = (url: URL) =>
    url.origin === services.webBase && url.pathname.endsWith('/edits/options')
  await page.route(optionsMatcher, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await expect(page.getByTestId('edit-load-error')).toBeVisible()
  await captureMatrix(page, 'edit-approvals-error', { widths: [820] })
  await page.unroute(optionsMatcher)
}

async function verifyRevisionPage(
  page: Page,
  services: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
  editId: string,
) {
  const revisionsUrl =
    services.webBase +
    '/workbench/cy/projects/' +
    services.projectId +
    '/revisions?workspaceId=' +
    services.workspaceId +
    '&editId=' +
    editId
  await page.goto(revisionsUrl)
  await expect(page.getByTestId('rev-workspace')).toBeVisible()
  await expect(page.getByTestId('rev-revision-item')).toHaveCount(1)
  await verifyProjectNavigationFocus(page)
  await captureMatrix(page, 'revisions')

  const revisionMatcher = (url: URL) =>
    url.origin === services.webBase && url.pathname.endsWith(`/edits/${editId}/revisions`)
  await page.route(revisionMatcher, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await expect(page.getByTestId('rev-error')).toBeVisible()
  await captureMatrix(page, 'revisions-error', { widths: [820] })
  await page.unroute(revisionMatcher)
}

async function verifyHistoryPage(
  page: Page,
  services: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
) {
  const historyUrl =
    services.webBase +
    '/workbench/cy/projects/' +
    services.projectId +
    '/history?workspaceId=' +
    services.workspaceId
  await page.goto(historyUrl)
  await expect(page.getByTestId('history-entry')).toHaveCount(1)
  await verifyProjectNavigationFocus(page)
  await captureMatrix(page, 'history')

  const historyMatcher = (url: URL) =>
    url.origin === services.webBase &&
    url.pathname.startsWith('/api/') &&
    url.pathname.endsWith(`/projects/${services.projectId}/history`)
  await page.route(historyMatcher, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.reload()
  await expect(page.getByTestId('history-error')).toBeVisible()
  await captureMatrix(page, 'history-error', { widths: [820] })
  await page.unroute(historyMatcher)
}

async function verifyEditApprovalWritePages(
  page: Page,
  services: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
) {
  await verifyEditApprovalPage(page, services)
  const editId = await createApprovedHistory(services)
  await verifyRevisionPage(page, services, editId)
  await verifyHistoryPage(page, services)
  return editId
}

function editApprovalUrls(
  services: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
  editId: string,
) {
  const base = services.webBase + '/workbench/cy/projects/' + services.projectId
  const workspace = '?workspaceId=' + services.workspaceId
  return {
    edit: base + '/edit-approvals' + workspace,
    revisions: base + '/revisions' + workspace + '&editId=' + editId,
    history: base + '/history' + workspace,
  }
}

async function verifyEditApprovalReadonlyPages(
  page: Page,
  services: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
  editId: string,
) {
  const urls = editApprovalUrls(services, editId)
  const viewerEmail = `edit-state-viewer-${STAGE}@example.test`
  const viewer = await createSessionAccount(services.apiBase, viewerEmail, '状态重构审批只读成员')
  const invitation = await inviteMember(
    services.apiBase,
    services.cookie,
    services.workspaceId,
    viewerEmail,
    'viewer',
  )
  await acceptInvitation(services.apiBase, viewer.cookie, invitation)
  await addCookieHeader(page, viewer.cookie, services.webBase)
  const writes: string[] = []
  page.on('request', (request) => {
    if (
      request.method() !== 'GET' &&
      (request.url().includes('/edits') || request.url().includes('/history'))
    ) {
      writes.push(request.method() + ' ' + new URL(request.url()).pathname)
    }
  })
  await page.goto(urls.edit)
  await expect(page.getByTestId('edit-approvals-workspace')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('edit-readonly-note')).toBeVisible()
  await page.goto(urls.revisions)
  await expect(page.getByTestId('rev-workspace')).toHaveAttribute('data-can-write', 'false')
  await page.goto(urls.history)
  await expect(page.getByTestId('history-workspace')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('history-readonly-note')).toBeVisible()
  await removeMember(services.apiBase, services.cookie, services.workspaceId, viewer.userId)
  await page.reload()
  await expect(page.getByTestId('history-denied')).toBeVisible()
  await page.goto(urls.edit)
  await expect(page.getByTestId('edit-approvals-denied')).toBeVisible()
  await page.goto(urls.revisions)
  await expect(page.getByTestId('revisions-denied')).toBeVisible()
  expect(writes).toEqual([])
}

test('修前修后对照：审批、修订与成片历史矩阵、异常态、焦点及只读撤权', async ({ page }) => {
  const services = await startEditApprovalWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, services.webBase, blocked, [
      new URL(services.platform.url).origin,
      new URL(services.apiBase).origin,
    ])
    await addCookieHeader(page, services.cookie, services.webBase)
    const editId = await verifyEditApprovalWritePages(page, services)
    await verifyEditApprovalReadonlyPages(page, services, editId)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
