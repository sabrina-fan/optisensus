import { test, expect, type Page, type Locator } from '@playwright/test'
import { seedHistoryText } from '../../api/test/support/project-history-text.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorRuntime, closeParts } from './support/editor-web-infra.mts'
import {
  startEditApprovalWebServices,
  type EditApprovalWebServices,
} from './support/cy-006-edit-approval-web-services.mts'
import { startStudioWebServices, openStudio, uploadPdf } from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  createProject,
  permissionApiRequest,
  revokeEntitlement,
} from './support/permissions-web-api.mts'

async function isolate(page: Page, url: string, origins: string[]) {
  const blocked: string[] = []
  await blockExternal(page, new URL(url).origin, blocked, origins)
  return blocked
}

async function createEdit(page: Page, s: EditApprovalWebServices) {
  await page.goto(s.webBase + '/login')
  await page.getByTestId('login-email').fill(s.email)
  await page.getByTestId('login-password').fill(s.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(
    s.webBase + '/workbench/cy/projects/' + s.projectId + '/edit-approvals?workspaceId=' + s.workspaceId,
  )
  await page.getByTestId('edit-options-snapshot-select').selectOption(s.snapshotId)
  await page.getByTestId('edit-create-button').click()
  const item = page.getByTestId('edit-list-item')
  await expect(item).toHaveAttribute('data-version', '1')
  return item
}

async function confirm(page: Page, button: Locator, accept: boolean) {
  const dialog = page.waitForEvent('dialog')
  const click = button.click()
  const prompt = await dialog
  const message = prompt.message()
  if (accept) await prompt.accept()
  else await prompt.dismiss()
  await click
  return message
}

async function closeTask(page: Page, item: Locator, id: string) {
  const close = item.locator('..').getByRole('button', { name: '关闭任务' })
  const saved = page.waitForResponse((r) => r.url().endsWith('/' + id + '/close'))
  expect(await confirm(page, close, true)).toContain('保留')
  expect((await saved).status()).toBe(200)
  await expect(page).toHaveURL(/\/history\?/u)
  await expect(page.getByRole('button', { name: '重新打开' })).toBeVisible()
  const recent = page.waitForResponse((r) => r.url().endsWith('/history/tasks'))
  await page.reload()
  const data: unknown = await (await recent).json()
  expect(data).toMatchObject({ tasks: [{ id, closed: true }] })
  await expect(page.getByText(/最近任务 · 1/u)).toBeVisible()
  await expect(page.getByRole('button', { name: '重新打开' })).toBeVisible()
}

async function exerciseTask(page: Page, item: Locator, attribute: string, verify: () => Promise<void>) {
  const id = await item.getAttribute(attribute)
  if (!id) throw new Error('缺少任务编号')
  await closeTask(page, item, id)
  const reopened = page.waitForResponse((r) => r.url().endsWith('/' + id + '/reopen'))
  await page.getByRole('button', { name: '重新打开' }).press('Enter')
  expect((await reopened).status()).toBe(200)
  await expect(item).toHaveAttribute(attribute, id, { timeout: 15000 })
  await verify()
  await closeTask(page, item, id)
  const remove = page.getByRole('button', { name: '删除任务' })
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/' + id + '/delete')) writes.push(r.method())
  })
  expect(await confirm(page, remove, false)).toContain('素材和成片')
  await expect(remove).toBeVisible()
  expect(writes).toEqual([])
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/history/tasks'))
  await confirm(page, remove, true)
  const result: unknown = await (await refreshed).json()
  expect(result).toMatchObject({ tasks: [] })
  expect(writes).toEqual(['POST'])
  await expect(page.getByRole('button', { name: '重新打开' })).toHaveCount(0)
}

test('CY-008 CY-HISTORY-REOPEN 动画关闭、最近任务、重开原检查点、取消和确认删除', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  try {
    const blocked = await isolate(
      page,
      s.webBase,
      [s.apiBase, s.platform.url].map((url) => new URL(url).origin),
    )
    const item = await createEdit(page, s)
    await page.getByTestId('edit-pause-slot-select').selectOption('B')
    await page.getByTestId('edit-pause-button').click()
    const banner = page.getByTestId('edit-paused-banner')
    await expect(banner).toContainText('排版 B')
    await exerciseTask(page, item, 'data-edit-id', async () => {
      await expect(banner).toContainText('排版 B')
      await expect(item).toHaveAttribute('data-version', '1')
      await expect(page.getByTestId('edit-resume-button')).toBeEnabled()
    })
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY-008 CY-HISTORY-REOPEN 图书重开同一制作记录，确认删除保留成片', async ({ page }) => {
  const s = await startStudioWebServices()
  try {
    const blocked = await isolate(page, s.webBase, s.allowedOrigins)
    await openStudio(page, s)
    await uploadPdf(page)
    await prepareDraft(page)
    await page.getByTestId('creation-mode-smart').click()
    await page.getByTestId('creation-submit').click()
    const item = page.getByTestId('creation-run')
    await expect(item).toHaveAttribute('data-status', 'completed', { timeout: 90000 })
    const id = await item.getAttribute('data-run-id')
    const url = page.url()
    await exerciseTask(page, item, 'data-run-id', () =>
      expect(item).toHaveAttribute('data-status', 'completed'),
    )
    await page.goto(url)
    await expect(page.getByTestId('creation-no-runs')).toBeVisible()
    await expect(page.getByTestId('book-studio-export-creation')).toHaveAttribute('data-run-id', id!)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY-008 CY-HISTORY-REOPEN 忙时关闭返回 409，放行后原审批继续', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  try {
    const blocked = await isolate(
      page,
      s.webBase,
      [s.apiBase, s.platform.url].map((url) => new URL(url).origin),
    )
    const item = await createEdit(page, s)
    const id = await item.getAttribute('data-edit-id')
    const gate = s.platform.pauseNextHold()
    const path =
      '/v1/workbench/workspaces/' +
      s.workspaceId +
      '/workbenches/cy/projects/' +
      s.projectId +
      '/edits/' +
      id +
      '/approvals'
    const active = permissionApiRequest(s.apiBase, path, {
      method: 'POST',
      cookie: s.cookie,
      body: { stage: 'screenshots', version: 1, slot: 'B' },
    })
    try {
      await Promise.race([
        gate.started,
        active.then(() => {
          throw new Error('未进入渲染')
        }),
      ])
      const denied = page.waitForResponse((r) => r.url().endsWith('/' + id + '/close'))
      await confirm(page, item.locator('..').getByRole('button', { name: '关闭任务' }), true)
      expect((await denied).status()).toBe(409)
      await expect(item.locator('..').getByRole('alert')).toContainText('正在处理')
    } finally {
      gate.release()
    }
    expect((await active).status).toBe(200)
    await page.reload()
    await expect(item).toHaveAttribute('data-stage', 'sample')
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function historyFixture(page: Page, r: Awaited<ReturnType<typeof startEditorRuntime>>) {
  const api = r.api.base,
    email = 'history-long@example.test'
  const account = await createSessionAccount(api, email, '历史验收')
  const workspaceId = await createWorkspace(api, email, '字幕测试空间')
  const ownerNamespace = await grantEntitlement(api, account.cookie, workspaceId, 'cy')
  const { id: projectId } = await createProject(api, account.cookie, workspaceId, 'cy', '城市的清晨')
  const samples = await seedHistoryText(
    r.space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!,
    { workspaceId, ownerNamespace, projectId, workbench: 'cy' },
    account.userId,
    [42000, 120000, 120001],
  )
  const url = r.web.base
  const blocked = await isolate(page, url, [new URL(api).origin, new URL(r.platform.url).origin])
  const split = account.cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ name: account.cookie.slice(0, split), value: account.cookie.slice(split + 1), url }])
  await page.goto(url + '/workbench/cy/projects/' + projectId + '/history?workspaceId=' + workspaceId)
  return { blocked, samples, revoke: () => revokeEntitlement(api, account.cookie, workspaceId, 'cy') }
}

async function choose(page: Page, n: number) {
  await page
    .locator('[data-version-no="' + n + '"]')
    .getByTestId('history-select-entry')
    .press('Enter')
  await expect(page.getByTestId('history-detail-panel')).toContainText('V' + n)
  await expect(page.getByTestId('history-text')).toHaveCount(0)
}

async function expand(page: Page, expected: string) {
  await page.getByTestId('history-fulltext').press('Enter')
  const text = page.getByTestId('history-text')
  await expect(text).toBeVisible({ timeout: 12000 })
  expect((await text.textContent()) === expected).toBe(true)
  await expect(text.locator('a,script')).toHaveCount(0)
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}

async function lateResponse(page: Page, expected: string) {
  const release = deferred()
  const pending = deferred()
  const finished = deferred()
  await page.route(
    '**/fulltext/2?part=0',
    async (route) => {
      const response = await route.fetch()
      pending.resolve()
      await release.promise
      try {
        await route.fulfill({ response })
      } finally {
        finished.resolve()
      }
    },
    { times: 1 },
  )
  await choose(page, 2)
  await page.getByTestId('history-fulltext').press('Enter')
  try {
    await pending.promise
    await choose(page, 1)
    await expand(page, expected)
  } finally {
    release.resolve()
  }
  await finished.promise
  expect((await page.getByTestId('history-text').textContent()) === expected).toBe(true)
}

test('CY-008 CY-HISTORY-FULLTEXT 两版分段全文、摘要损坏、迟到响应、超限和撤权', async ({ page }) => {
  const runtime = await startEditorRuntime({ batchLabel: 'histlongweb' })
  try {
    const requests: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/fulltext/')) requests.push(new URL(r.url()).search)
    })
    const { samples, blocked, revoke } = await historyFixture(page, runtime)
    await choose(page, 2)
    expect(requests).toEqual([])
    await expand(page, samples[1]!.subtitleSrt)
    expect(requests).toEqual(['?part=0', '?part=1', '?part=2', '?part=3'])
    await choose(page, 1)
    await expand(page, samples[0]!.subtitleSrt)
    await lateResponse(page, samples[0]!.subtitleSrt)
    const toggle = page.getByTestId('history-fulltext')
    const alert = page.getByTestId('history-detail-panel').getByRole('alert')
    await choose(page, 3)
    await toggle.press('Enter')
    await expect(alert).toContainText('120000')
    await choose(page, 2)
    await page.route(
      '**/fulltext/2?part=1',
      async (route) => {
        const response = await route.fetch()
        const data: unknown = await response.json()
        if (!data || typeof data !== 'object' || !('text' in data) || typeof data.text !== 'string')
          throw new Error('缺少字幕分段')
        await route.fulfill({ response, json: { ...data, text: '坏' + data.text.slice(1) } })
      },
      { times: 1 },
    )
    await toggle.press('Enter')
    await expect(alert).toContainText('校验失败')
    await expect(page.getByTestId('history-text')).toHaveCount(0)
    await page.route(
      '**/fulltext/2?part=1',
      async (route) => {
        await revoke()
        await route.continue()
      },
      { times: 1 },
    )
    await toggle.press('Enter')
    await expect(alert).toContainText('无权')
    await expect(page.getByTestId('history-text')).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await closeParts(runtime)
  }
})
