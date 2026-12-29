import { expect, test, type Page } from '@playwright/test'
import { create, directorServices, owner } from './support/ic-005-services.mts'
import { acceptInvitation, createSessionAccount, inviteMember } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'

async function focusPosition(page: Page) {
  return page.locator(':focus').evaluate((el) => {
    const board = el.closest('[data-testid="board"]')!
    const box = board.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const node = el.closest('[data-node]')
    const oversized = el === node && (r.width > box.width || r.height > box.height)
    const front = el.contains(document.elementFromPoint(x, y))
    const inside =
      oversized ||
      (r.left >= Math.max(0, box.left) &&
        r.top >= Math.max(0, box.top) &&
        r.right <= Math.min(innerWidth, box.right) &&
        r.bottom <= Math.min(innerHeight, box.bottom))
    return { name: el.getAttribute('aria-label'), node: node?.getAttribute('data-node'), front, inside, x, y }
  })
}
async function view(page: Page) {
  return JSON.parse((await page.getByTestId('board').getAttribute('data-view'))!) as {
    x: number
    y: number
    k: number
  }
}

async function traverse(page: Page, label: string, readOnly = false) {
  const board = page.getByTestId('board')
  await board.focus()
  const names = ['left', 'right'].flatMap((id) =>
    readOnly ? [id, '编辑' + id, '属性'] : [id, '编辑' + id, '输出端口', '属性', '复制', '删除节点'],
  )
  // The previous node's hover actions are hidden until focus enters that node again.
  const reverse = names.slice(names.length / 2, -1).reverse()
  const steps = [...names, ...reverse, ...(readOnly ? [] : ['输出端口']), '编辑left', 'left']
  for (const [i, name] of steps.entries()) {
    await page.keyboard.press(i < names.length ? 'Tab' : 'Shift+Tab')
    const hit = await focusPosition(page)
    expect(hit, label + ' ' + i).toMatchObject({ name, front: true, inside: true })
    expect((await view(page)).k).toBe(1.25)
    if (name === '编辑right' && i < names.length)
      await page.screenshot({ path: test.info().outputPath(label + '.png'), animations: 'disabled' })
  }
  await expect(page.getByTestId('board-save')).toBeDisabled()
}

async function checkGestures(page: Page) {
  const board = page.getByTestId('board')
  const first = page.getByTestId('board-node').first()
  await board.focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const preview = page.getByTestId('link-preview')
  await expect(preview).toHaveCount(1)
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  const second = page.getByTestId('board-node').last()
  await expect(second).toBeFocused()
  await expect(preview).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  const before = await view(page)
  const box = (await second.boundingBox())!
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x - 40, y + 12, { steps: 4 })
  await expect(board).not.toHaveAttribute('data-view', JSON.stringify(before))
  await page.keyboard.press('Escape')
  await page.mouse.up({ button: 'middle' })
  expect(await view(page)).toEqual(before)
  await expect(page.getByTestId('board-save')).toBeDisabled()
  await page.mouse.click(x, y)
  expect(await view(page)).toEqual(before)
  await page.mouse.down()
  await page.mouse.move(x + 30, y + 20, { steps: 5 })
  await page.mouse.up()
  expect(await view(page)).toEqual(before)
  await expect(page.getByTestId('board-save')).toBeEnabled()
  await page.keyboard.press('Control+z')
  await expect(second).toBeFocused()
  await expect(page.getByTestId('board-save')).toBeDisabled()
  expect((await focusPosition(page)).front).toBe(true)
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, 120)
  await expect(board).not.toHaveAttribute('data-view', JSON.stringify(before))
  const zoomed = await view(page)
  expect(zoomed.k).toBeLessThan(before.k)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x - 48, y - 24, { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  const manual = await view(page)
  expect(manual.x).toBeCloseTo(zoomed.x - 48)
  await board.focus()
  await page.keyboard.press('Tab')
  await expect(first).toBeFocused()
  expect((await view(page)).k).toBe(manual.k)
  expect((await view(page)).x).not.toBe(manual.x)
  const saved = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/document'))
  await page.getByTestId('board-save').click()
  const payload: unknown = (await saved).postDataJSON()
  expect(payload).toMatchObject({ document: { viewport: manual } })
  await expect(page.getByTestId('board-save')).toBeDisabled()
}
test('UI-004 逐项键盘浏览双节点不修改画布', async ({ page }) => {
  const services = await directorServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    const user = await owner(services.apiBase, 'boardfocus')
    const canvas = await create(user, '焦点分镜', true)
    await login(page, services.webBase, user.headers.Cookie)
    await page.goto(
      services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + canvas.id,
    )
    await expect(page.getByTestId('board-node')).toHaveCount(2)
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/canvases/') && r.method() !== 'GET') writes.push(r.method())
    })
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      for (const colorScheme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await traverse(page, width + '-' + colorScheme)
      }
    }
    expect(writes).toEqual([])
    await page.setViewportSize({ width: 390, height: 844 })
    const viewer = await createSessionAccount(services.apiBase, 'reader@example.test', 'reader')
    const invite = await inviteMember(
      services.apiBase,
      user.headers.Cookie,
      user.workspace,
      viewer.email,
      'viewer',
    )
    await acceptInvitation(services.apiBase, viewer.cookie, invite)
    await login(page, services.webBase, viewer.cookie)
    await page.reload()
    await expect(page.getByTestId('board-status')).toContainText('只读')
    await traverse(page, 'viewer', true)
    await expect(page.getByLabel('输出端口').first()).toBeDisabled()
    await login(page, services.webBase, user.headers.Cookie)
    await page.reload()
    await expect(page.getByTestId('board-status')).toContainText('已保存')
    await checkGestures(page)
    expect(writes).toEqual(['PUT'])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
