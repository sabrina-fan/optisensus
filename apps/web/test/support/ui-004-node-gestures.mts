import { expect, type Locator, type Page } from '@playwright/test'

export function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

export async function center(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

export async function checkDoubleClick(page: Page, nodes: Locator, path: string) {
  const text = nodes.first()
  const body = text.getByText(/双击编辑/)
  const dialog = page.getByRole('dialog', { name: '节点属性' })
  const point = await center(body)
  await body.click()
  await expect(text).toHaveAttribute('data-selected', 'true')
  await expect(dialog).toHaveCount(0)
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 3, point.y)
  await page.mouse.up()
  expect(await center(body)).toEqual(point)
  await body.dblclick()
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('正文').fill('海边日落')
  await button(page, '应用修改').click()
  await expect(text).toContainText('海边日落')
  await text.locator('header strong').dblclick()
  await expect(dialog.getByLabel('正文')).toHaveValue('海边日落')
  await page.screenshot({ path, animations: 'disabled' })
  await dialog.getByLabel('节点名称').fill('傍晚')
  await button(page, '应用修改').click()
  await expect(text).toHaveAccessibleName('傍晚')
  await text.press('Enter')
  await expect(dialog.getByLabel('节点名称')).toHaveValue('傍晚')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
}

export async function checkTouchDrag(page: Page, nodes: Locator) {
  const text = nodes.first()
  const start = await center(text.getByText(/双击编辑/))
  const before = await center(text)
  const session = await page.context().newCDPSession(page)
  async function move() {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: start.x + 70, y: start.y + 44 }],
    })
    await expect.poll(async () => (await center(text)).x).toBeGreaterThan(before.x + 50)
  }
  await move()
  await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await expect.poll(() => center(text)).toEqual(before)
  await expect(nodes.last()).toHaveAttribute('data-selected', 'true')
  await move()
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(text).toHaveAttribute('data-selected', 'true')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, '撤销').click()
  await expect.poll(() => center(text)).toEqual(before)
  await button(page, '重做').click()
  await expect.poll(async () => (await center(text)).x).toBeGreaterThan(before.x + 50)
}

export async function checkReadOnlyDrag(page: Page) {
  const node = page.getByTestId('board-node')
  const before = await center(node)
  await node.getByText(/双击编辑/).dblclick()
  const dialog = page.getByRole('dialog', { name: '节点属性' })
  await expect(dialog.getByLabel('正文')).toBeDisabled()
  await expect(button(page, '应用修改')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.mouse.move(before.x, before.y)
  await page.mouse.down()
  await page.mouse.move(before.x + 60, before.y + 40, { steps: 6 })
  expect(await center(node)).toEqual(before)
  await page.mouse.up()
  expect(await center(node)).toEqual(before)
  await expect(button(page, '保存画布')).toBeDisabled()
}
