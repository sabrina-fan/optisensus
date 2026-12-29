import {
  revokeEntitlement,
  createSessionAccount,
  inviteMember,
  acceptInvitation,
} from './support/permissions-web-api.mts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'

import { expect, test, type Page } from '@playwright/test'
import { create, directorServices, owner } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'

let services: Awaited<ReturnType<typeof directorServices>>
test.beforeAll(async () => {
  services = await directorServices(true)
})
test.afterAll(async () => {
  await services?.close()
})
async function setup(page: Page, name: string) {
  const { apiBase, webBase, assets, blocked } = services
  const user = await owner(apiBase, name)
  const canvas = await create(user, '合成取景', true)
  await blockExternal(page, webBase, blocked, [new URL(assets.url).origin])
  await login(page, webBase, user.headers.Cookie)
  const url = webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + canvas.id
  await page.goto(url)
  const left = page.getByRole('article', { name: 'left' })
  await expect(left).toBeVisible()
  return { user, canvas, url, left }
}
for (const action of ['double', 'enter']) {
  test('IC-005 从导演节点进入当前画布导演台并回焦 ' + action, async ({ page }, info) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const { left, url } = await setup(page, 'entry-' + action)
    if (action === 'double') await left.getByText('双击编辑导演台').dblclick()
    else await left.press('Enter')
    const stage = page.getByTestId('director-stage')
    await expect(page.getByRole('dialog')).toBeVisible()
    if (process.env.OPTISENSUS_DIRECTOR_UE_GLB) await expect(stage).toHaveAttribute('data-ready', 'true')
    await page.screenshot({ path: info.outputPath(action + '.png') })
    await expect(stage).toBeVisible()
    await expect(page).toHaveURL(url)
    await page.getByTestId('director-close').click()
    await expect(left).toBeFocused()
    expect(services.blocked).toEqual([])
  })
}
test('IC-005 改名保留，未保存不进导演台，撤权不打开或写入', async ({ page }) => {
  const { left, user } = await setup(page, 'entry-guard')
  const writes: string[] = []
  page.on('request', (r) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method())) writes.push(new URL(r.url()).pathname)
  })
  await left.hover()
  await left.getByRole('button', { name: '属性', exact: true }).click()
  await page.getByLabel('节点名称', { exact: true }).fill('海面远景')
  await page.getByRole('button', { name: '应用修改' }).click()
  const renamed = page.getByRole('article', { name: '海面远景' })
  await renamed.press('Enter')
  await expect(page.getByTestId('board-status')).toContainText('请先保存')
  await expect(page.getByTestId('director-stage')).toHaveCount(0)
  await expect(page.getByTestId('board-save')).toBeEnabled()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(left).toBeVisible()
  await expect(page.getByTestId('board-save')).toBeDisabled()
  await revokeEntitlement(services.apiBase, user.headers.Cookie, user.workspace, 'ic')
  await left.press('Enter')
  await expect(page.getByTestId('board-status')).toContainText('无权写入')
  await expect(page.getByTestId('director-stage')).toHaveCount(0)
  await expect(page.getByTestId('canvas-director-left')).toBeDisabled()
  expect(writes).toEqual([])
})

test('IC-005 保存只改目标导演节点，重开仍回原节点和原稿', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const { user, canvas, url } = await setup(page, 'entry-return')
  const right = page.getByRole('article', { name: 'right' })
  await right.press('Enter')
  await expect(page.getByTestId('director-stage')).toBeVisible()
  await page.getByRole('button', { name: '保存工程与机位' }).click()
  await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await expect(right).toBeFocused()
  await expect(page).toHaveURL(url)
  const read = await fetch(user.base + '/' + canvas.id, { headers: user.headers })
  const saved = parseCanvas(asRecord(await read.json())?.canvas)
  expect(saved?.document.nodes[0]).toEqual(canvas.document.nodes[0])
  expect(saved?.document.nodes[1]?.metadata.directorProject).toBeDefined()
  await page.reload()
  await right.dblclick()
  await expect(page.getByTestId('director-stage')).toBeVisible()
  await expect(page.getByTestId('director-close')).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(right).toBeFocused()
})

test('IC-005 换只读成员后直接打开与侧栏均不得编辑', async ({ page }) => {
  const { user, url, left } = await setup(page, 'entry-read')
  const viewer = await createSessionAccount(services.apiBase, 'view-entry@example.test', '只读')
  await acceptInvitation(
    services.apiBase,
    viewer.cookie,
    await inviteMember(services.apiBase, user.headers.Cookie, user.workspace, viewer.email, 'viewer'),
  )
  await login(page, services.webBase, viewer.cookie)
  await page.goto(url)
  await expect(page.getByTestId('canvas-director-left')).toBeDisabled()
  await left.dblclick()
  await expect(page.getByTestId('board-status')).toContainText('写入权限')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('board-save')).toBeDisabled()
})

test('IC-005 权限核对期间再次按键或切稿不重复打开旧场景', async ({ page }) => {
  const { user, url, left } = await setup(page, 'entry-switch')
  const other = await create(user, '下一稿', true)
  await page.goto(url, { waitUntil: 'networkidle' })
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  let hits = 0
  const path = '**/api/workbench/workbenches'
  await page.route(path, async (route) => {
    hits++
    await hold
    await route.continue()
  })
  const request = page.waitForRequest(path)
  try {
    await left.press('Enter')
    await request
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: '画布库', exact: true }).click()
    await page.getByTestId('canvas-item').filter({ hasText: '下一稿' }).click()
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', other.id)
  } finally {
    release()
  }
  await (await request).response()
  await page.waitForLoadState('networkidle')
  await expect(page.getByTestId('director-stage')).toHaveCount(0)
  expect(hits).toBe(1)
  await left.press('Enter')
  await expect(page.getByTestId('director-stage')).toBeVisible()
  await page.getByTestId('director-close').click()
  await expect(left).toBeFocused()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', other.id)
  expect(services.blocked).toEqual([])
})
