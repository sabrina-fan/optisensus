import { expect, type Page } from '@playwright/test'
import { MOD, dragBy, dragFromTo, node, openApp, wires } from './helpers.ts'

export async function loadProject({ page }: { page: Page }) {
  const watcher = await openApp(page)
  await expect(page.locator('article.node')).toHaveCount(6)
  await expect(wires(page)).toHaveCount(5)

  for (const [name, kind] of [
    ['镜头脚本', '文本'],
    ['场景参考', '图片'],
    ['镜头预览', '视频'],
    ['环境声', '音频'],
    ['时间轴', '剪辑'],
    ['成片输出', '交付'],
  ] as const) {
    await expect(node(page, name, kind)).toBeVisible()
  }

  const legend = page.getByRole('group', { name: '按节点类别高亮' })
  await expect(legend.getByRole('button')).toHaveCount(6)
  await expect(legend.getByRole('button', { name: '高亮视频类节点' })).toHaveAttribute('aria-pressed', 'false')

  await expect(page.getByText('示例', { exact: true }).first()).toBeVisible()
  expect(watcher.external).toEqual([])
  expect(watcher.errors).toEqual([])
}

export async function persistTheme({ page }: { page: Page }) {
  await openApp(page)
  const toggle = page.getByRole('button', { name: '切换主题' })
  const bg = () => page.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--os-color-bg').trim())
  expect(await bg()).toBe('#f4eee4')
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await bg()).toBe('#191511')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: '切换主题' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
}

export async function createNode({ page }: { page: Page }) {
  await openApp(page)
  await page.getByRole('button', { name: '新建节点', exact: true }).click()
  await page.getByRole('menuitem', { name: '新建文本' }).click()
  await expect(page.locator('article.node')).toHaveCount(7)
  await expect(page.getByRole('group', { name: /文本，文本节点/ })).toHaveCount(1)
  await expect(page.locator('#selCount')).toContainText('已选 1 / 7')

  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.locator('article.node')).toHaveCount(6)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(page.locator('article.node')).toHaveCount(7)
  await page.keyboard.press(`${MOD}+z`)
  await expect(page.locator('article.node')).toHaveCount(6)
  await expect(page.getByRole('button', { name: '重做', exact: true })).toBeEnabled()
}

export async function editConnections({ page }: { page: Page }) {
  await openApp(page)
  const link = page.getByRole('button', { name: '连线', exact: true })
  // 环境声 → 成片输出（新增）
  await link.click()
  await node(page, '环境声', '音频').click({ position: { x: 120, y: 14 } })
  await node(page, '成片输出', '交付').click({ position: { x: 120, y: 14 } })
  await expect(wires(page)).toHaveCount(6)

  // 重复连接被拒绝
  await link.click()
  await node(page, '环境声', '音频').click({ position: { x: 120, y: 14 } })
  await node(page, '成片输出', '交付').click({ position: { x: 120, y: 14 } })
  await expect(wires(page)).toHaveCount(6)
  await expect(page.locator('#note')).toContainText('不可重复连接或形成环路')
  await page.keyboard.press('Escape')

  // 环路被拒绝：成片输出没有输出端口，用 镜头预览 → 镜头脚本 的环路尝试
  await link.click()
  await node(page, '镜头预览', '视频').click({ position: { x: 120, y: 14 } })
  await node(page, '镜头脚本', '文本').click({ position: { x: 120, y: 14 } })
  await expect(wires(page)).toHaveCount(6)
  await expect(page.locator('#note')).toContainText('不可重复连接或形成环路')
  await page.keyboard.press('Escape')

  // 点击输入端口断开 音频→时间轴
  await page.getByRole('button', { name: /断开.*环境声.*时间轴/ }).click()
  await expect(wires(page)).toHaveCount(5)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(wires(page)).toHaveCount(6)
}

export async function groupNodes({ page }: { page: Page }) {
  await openApp(page)
  const text = node(page, '镜头脚本', '文本')
  const image = node(page, '场景参考', '图片')
  await text.click({ position: { x: 120, y: 14 } })
  await image.click({ position: { x: 120, y: 14 }, modifiers: ['Shift'] })
  await expect(page.locator('#selCount')).toContainText('已选 2')

  await page.keyboard.press(`${MOD}+g`)
  await expect(text).toHaveAttribute('data-group', /.+/)
  await expect(image).toHaveAttribute('data-group', /.+/)

  // 只点其中一个，整组移动
  const before = await text.boundingBox()
  const imageBefore = await image.boundingBox()
  await page.keyboard.press('Escape')
  await text.click({ position: { x: 120, y: 14 } })
  await expect(page.locator('#selCount')).toContainText('已选 2')
  await dragBy(page, { x: before!.x + 110, y: before!.y + 16 }, 70, 36)
  const after = await text.boundingBox()
  const imageAfter = await image.boundingBox()
  expect(after!.x - before!.x).toBeGreaterThan(40)
  expect(imageAfter!.x - imageBefore!.x).toBeGreaterThan(40)

  await page.keyboard.press(`${MOD}+${MOD === 'Meta' ? 'Shift' : 'Shift'}+g`)
  await expect(text).not.toHaveAttribute('data-group', /.+/)
}

export async function copySelection({ page }: { page: Page }) {
  await openApp(page)
  const box = await page.locator('#surface').boundingBox()
  await page.getByRole('button', { name: '框选', exact: true }).click()
  // 框住左侧的脚本与参考图
  const text = await node(page, '镜头脚本', '文本').boundingBox()
  const image = await node(page, '场景参考', '图片').boundingBox()
  const left = Math.min(text!.x, image!.x) - 14
  const top = Math.min(text!.y, image!.y) - 14
  const right = Math.max(text!.x + text!.width, image!.x + image!.width) + 10
  const bottom = Math.max(text!.y + text!.height, image!.y + image!.height) + 10
  expect(left).toBeGreaterThan(box!.x - 1)
  await dragFromTo(page, { x: left, y: top }, { x: right, y: bottom })
  await expect(page.locator('#selCount')).toContainText('已选 2')
  await page.getByRole('button', { name: '框选', exact: true }).click()

  // 复制粘贴两个节点（复制后先取消选择，再粘贴）
  await page.keyboard.press(`${MOD}+c`)
  await page.keyboard.press('Escape')
  await page.keyboard.press(`${MOD}+v`)
  await expect(page.locator('article.node')).toHaveCount(8)
  await expect(page.locator('#selCount')).toContainText('已选 2 / 8')
  await page.keyboard.press(`${MOD}+z`)
  await expect(page.locator('article.node')).toHaveCount(6)
}

export async function deleteNode({ page }: { page: Page }) {
  await openApp(page)
  const audio = node(page, '环境声', '音频')
  await audio.click({ position: { x: 120, y: 14 } })
  await page.keyboard.press('Delete')
  await expect(page.locator('article.node')).toHaveCount(5)
  await expect(wires(page)).toHaveCount(4)
  await page.keyboard.press(`${MOD}+z`)
  await expect(page.locator('article.node')).toHaveCount(6)
  await expect(wires(page)).toHaveCount(5)
}

export async function navigateCanvas({ page }: { page: Page }) {
  await openApp(page)
  const percent = page.locator('#percent')
  const before = await percent.textContent()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  const zoomed = await percent.textContent()
  expect(zoomed).not.toBe(before)
  await page.getByRole('button', { name: '缩小', exact: true }).click()
  await expect(percent).toHaveText(before!)
  await page.getByRole('button', { name: '适应窗口', exact: true }).click()
  await expect(percent).toHaveText(before!)

  const surface = await page.locator('#surface').boundingBox()
  await page.mouse.move(surface!.x + surface!.width / 2, surface!.y + surface!.height / 2)
  const beforeWheel = await percent.textContent()
  await page.mouse.wheel(0, -400)
  await expect(percent).not.toHaveText(beforeWheel!)
  await page.getByRole('button', { name: '适应', exact: true }).click()
  await expect(percent).toHaveText(before!)

  // 空格 + 拖动平移
  const transform = () => page.locator('#stage').evaluate((el) => el.style.transform)
  const t0 = await transform()
  await page.keyboard.down('Space')
  await dragFromTo(page, { x: surface!.x + surface!.width / 2, y: surface!.y + surface!.height / 2 }, { x: surface!.x + surface!.width / 2 + 80, y: surface!.y + surface!.height / 2 + 40 })
  await page.keyboard.up('Space')
  expect(await transform()).not.toBe(t0)
}
