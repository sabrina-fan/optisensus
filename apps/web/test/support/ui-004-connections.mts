import { writeFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
export async function connections(page: Page, evidence: string) {
  await page.getByRole('button', { name: '125%', exact: true }).click()
  const nodes = page.getByTestId('board-node')
  const edges = page.getByTestId('board-edge')
  await nodes.first().getByLabel('输出端口').dragTo(nodes.last().getByLabel('输入端口'))
  await expect(edges).toHaveCount(1)
  await nodes.last().getByLabel('输出端口').dragTo(nodes.first().getByLabel('输入端口'))
  await expect(edges).toHaveCount(1)
  await expect(page.getByTestId('board-status')).toContainText('循环')
  await nodes.last().getByLabel('输入端口').click()
  await expect(edges).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(edges).toHaveCount(1)
  await nodes.last().click({ button: 'right' })
  const menu = page.getByRole('group', { name: '节点操作' })
  await expect(menu).toBeVisible()
  await page.screenshot({ path: resolve(evidence, 'node-menu.png') })
  await menu.getByRole('button', { name: '复制节点' }).click()
  await expect(nodes).toHaveCount(3)
  await page.keyboard.press('Control+z')
  await expect(nodes).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
}

export async function assistant(page: Page, evidence: string) {
  await page.getByRole('button', { name: '创作工具', exact: true }).click()
  for (const name of ['AI 图片创作', 'AI 视频创作', '图片工作流', '视频翻拍', 'Hypit 视频复刻'])
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible()
  await page.getByRole('button', { name: '我的素材', exact: true }).click()
  await expect(page.getByTestId('personal-assets-panel')).toBeVisible()
  await page.getByRole('button', { name: '提示词库', exact: true }).click()
  await expect(page.getByTestId('prompt-panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '画布助手', exact: true }).click({ timeout: 4000 })
  await expect(page.getByTestId('assistant-run-panel')).toBeVisible()
  await page.getByRole('button', { name: '折叠画布助手' }).click()
  await page.getByRole('button', { name: '展开画布助手' }).click()
  await page.screenshot({ path: resolve(evidence, 'assistant.png') })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '画布助手', exact: true })).toBeFocused()
}

export async function portClearance(page: Page, evidence: string) {
  const results = []
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await expect.poll(() => page.getByTestId('board').evaluate((el) => el.clientWidth)).toBe(width)
    await page.getByRole('button', { name: '适应', exact: true }).click()
    await expect
      .poll(() =>
        page
          .getByTestId('board-node')
          .last()
          .evaluate((el) => el.getBoundingClientRect().right),
      )
      .toBeGreaterThan(width * 0.8)
    const first = page.getByTestId('board-node').first()
    const input = first.getByLabel('输入端口')
    const output = page.getByTestId('board-node').last().getByLabel('输出端口')
    const edges = page.getByTestId('board-edge')
    await expect
      .poll(() => output.evaluate((el) => el.getBoundingClientRect().right))
      .toBeLessThanOrEqual(width)
    const rail = await page
      .getByRole('button', { name: '平移', exact: true })
      .evaluate((el) => el.parentElement!.getBoundingClientRect().right)
    const rect = await input.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const hit = [0.1, 0.5, 0.9].every(
        (t) => document.elementFromPoint(r.left + r.width * t, r.top + r.height / 2) === el,
      )
      return { left: r.left, width: r.width, height: r.height, hit }
    })
    const clearance = rect.left - rail
    results.push({ viewport: width, rail, ...rect, clearance })
    console.log('port', JSON.stringify(results.at(-1)))
    expect(clearance).toBeGreaterThanOrEqual(8)
    expect(rect.hit).toBe(true)
    expect(rect.width).toBeGreaterThanOrEqual(23.9)
    await output.dragTo(input)
    await expect(edges).toHaveCount(2)
    await input.click()
    await expect(edges).toHaveCount(1)
    await output.press('Enter')
    await input.press('Enter')
    await expect(edges).toHaveCount(2)
    await expect(input).toBeEnabled()
    await input.press('Enter')
    await expect(edges).toHaveCount(1)
    await page.screenshot({ path: resolve(evidence, 'ports-' + width + '.png') })
  }
  await writeFile(resolve(evidence, 'ports.json'), JSON.stringify(results))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.reload()
  await expect(page.getByTestId('board-edge')).toHaveCount(1)
}
