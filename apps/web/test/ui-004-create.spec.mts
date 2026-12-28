import { expect, test, type Page } from '@playwright/test'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  updateMemberRole,
} from './support/permissions-web-api.mts'
import { submitLoginForm } from './support/permissions-web-browser.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'

async function withMember(page: Page, run: (url: string, downgrade: () => Promise<void>) => Promise<void>) {
  const services = await startWebServices()
  const { apiBase, webBase } = services
  try {
    const blocked: string[] = []
    await blockExternal(page, webBase, blocked)
    const owner = await createSessionAccount(apiBase, 'owner@example.test', '空间负责人')
    const workspace = await createWorkspace(apiBase, owner.email, '合成画室')
    await grantEntitlement(apiBase, owner.cookie, workspace, 'ic')
    const member = await createSessionAccount(apiBase, 'artist@example.test', '画师')
    const invite = await inviteMember(apiBase, owner.cookie, workspace, member.email, 'member')
    await acceptInvitation(apiBase, member.cookie, invite)
    await page.goto(webBase + '/login')
    await submitLoginForm(page, member.email, permissionPasswords.changed)
    await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-role', 'member')
    await run(webBase + '/api/ic/canvas/' + workspace + '/canvases', () =>
      updateMemberRole(apiBase, owner.cookie, workspace, member.userId, 'viewer'),
    )
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
}

function controls(page: Page) {
  return {
    open: page.getByRole('link', { name: '打开画布项目' }),
    create: page.getByRole('button', { name: '新建空白画布' }),
    refresh: page.getByTestId('canvas-refresh-button'),
    loading: page.getByTestId('canvas-list-loading'),
    empty: page.getByTestId('canvas-empty'),
    board: page.getByTestId('board'),
    item: page.getByTestId('canvas-item'),
  }
}

async function hold(page: Page, url: string, action: () => Promise<void>) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(url, async (route) => {
    await gate
    await route.continue()
  })
  try {
    await action()
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
}

test('UI-004 水合前不显示空库或开放新建，首次可用点击只创建一次', async ({ page }, info) => {
  await withMember(page, async (url) => {
    const { open, create, loading, empty, board, item } = controls(page)
    let posts = 0
    page.on('request', (request) => {
      if (request.url() === url && request.method() === 'POST') posts++
    })
    await hold(page, new URL(url).origin + '/_next/**/*.js*', async () => {
      await open.click({ noWaitAfter: true })
      await expect(create).toBeVisible()
      await page.screenshot({ path: info.outputPath('initial.png') })
      expect(await create.isDisabled()).toBe(true)
      await expect(loading).toBeVisible()
      await expect(empty).toHaveCount(0)
    })
    await expect(empty).toBeVisible()
    await expect(create).toBeEnabled()
    await hold(page, url, async () => {
      const sent = page.waitForRequest((r) => r.url() === url && r.method() === 'POST')
      await create.click()
      await sent
      await expect(create).toBeDisabled()
      const box = await create.boundingBox()
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
    })
    await expect(board).toBeVisible()
    await expect(item).toHaveCount(1)
    const id = await item.getAttribute('data-canvas-id')
    await hold(page, url + '/' + id, async () => {
      await page.reload()
      await expect(page.getByTestId('canvas-detail-loading')).toBeVisible()
      await expect(create).toBeDisabled()
      await expect(controls(page).refresh).toBeDisabled()
    })
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', id!)
    await expect(item).toHaveCount(1)
    await expect(create).toBeEnabled()
    await expect(controls(page).refresh).toBeEnabled()
    expect(posts).toBe(1)
    await page.screenshot({ path: info.outputPath('created.png') })
  })
})

test('UI-004 首次列表未返回时不并发刷新，离开再进入后可创建和回访', async ({ page }) => {
  await withMember(page, async (url) => {
    const { open, create, refresh, loading, empty, board, item } = controls(page)
    await hold(page, url, async () => {
      const read = page.waitForRequest(url)
      await open.click()
      await read
      await expect(loading).toBeVisible()
      await expect(create).toBeDisabled()
      expect(await refresh.isDisabled()).toBe(true)
      await page.goBack()
      await expect(open).toBeVisible()
    })
    await open.click()
    await expect(empty).toBeVisible()
    await create.click()
    await expect(board).toBeVisible()
    await expect(item).toHaveCount(1)
    await page.goBack()
    await open.click()
    await expect(board).toBeVisible()
    await expect(item).toHaveCount(1)
  })
})

test('UI-004 新建请求在途撤销写权限时明确失败，重载只读且空库未变', async ({ page }) => {
  await withMember(page, async (url, downgrade) => {
    const { open, create, empty, board, item } = controls(page)
    const initial = page.waitForResponse(url)
    await open.click()
    await initial
    await expect(empty).toBeVisible()
    const denied = page.waitForResponse((r) => r.url() === url && r.request().method() === 'POST')
    await hold(page, url, async () => {
      const sent = page.waitForRequest((r) => r.url() === url && r.method() === 'POST')
      await create.click()
      await sent
      await downgrade()
    })
    expect((await denied).status()).toBe(403)
    await expect(page.getByRole('alert').filter({ hasText: /权限|无权|禁止/ })).toBeVisible()
    await expect(board).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('canvas-permission')).toContainText('只读')
    await expect(empty).toBeVisible()
    await expect(create).toBeDisabled()
    await expect(item).toHaveCount(0)
  })
})
