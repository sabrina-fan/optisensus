import { expect, test, type Page } from '@playwright/test'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { login, withAssistant } from './support/qa-ica-browser.mts'

async function delayFirstSaveReceipt(page: Page) {
  const writes: number[] = []
  await page.route('**/document', async (route) => {
    const response = await route.fetch()
    const body: unknown = await response.json()
    const canvas = parseCanvas(asRecord(body)?.canvas)
    if (!canvas) throw new Error('未收到有效画布回执')
    writes.push(canvas.document.nodes.length)
    console.log(
      '写回响应',
      response.status(),
      canvas.document.nodes.map((n) => n.type),
      canvas.document.edges.length,
    )
    // 仅延迟浏览器收到的回执，让既有草稿的自动保存计时器在视频请求期间到期。
    if (writes.length === 1) await page.clock.fastForward(3000)
    await route.fulfill({ response })
  })
  return writes
}

test('IC-005 视频写回回执前自动保存到期，刷新仍保留图片、视频及两条连线', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('movie-save')
    await login(page, origin, group.account.cookie)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.clock.install()
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    const by = (id: string) => page.getByTestId(id)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('新建空白画布').click()
    await expect(by('canvas-version')).toHaveText('v1')
    await by('canvas-director-new').click()
    await expect(by('director-stage')).toHaveAttribute('data-ready', 'true')
    await by('director-capture').click()
    await expect(by('director-capture-status')).toHaveAttribute('data-state', 'ok')
    await page.setViewportSize({ width: 390, height: 844 })
    await button('轨道').click()
    await page.clock.pauseAt(new Date(Date.now() + 60000))
    await page.getByLabel('时长（秒）').fill('0.04')
    await button('设置时长').click()
    await button('视频').click()
    const movie = by('director-movie')
    await button('导出 MP4').click()
    await expect(movie).toContainText('本地编码')
    await page.clock.runFor(20)
    await expect(movie).toContainText('导出完成')
    const writes = await delayFirstSaveReceipt(page)
    await button('写回视频节点').click()
    await expect(movie).toContainText('已写回视频节点')
    await expect(by('director-save-status')).toContainText('已保存')
    await page.screenshot({ path: info.outputPath('saved.png') })
    await by('director-close').click()
    await page.clock.resume()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(by('canvas-director-director-1')).toBeVisible()
    await page.reload()
    await expect(by('canvas-item')).toHaveCount(1)
    await by('canvas-item').click()
    await expect(by('canvas-director-director-1')).toBeVisible()
    await page.screenshot({ path: info.outputPath('reopen.png') })
    await expect(by('board-node')).toHaveCount(3)
    await expect(by('board-edge')).toHaveCount(2)
    await expect(by('director-movie-node')).toHaveCount(1)
    await expect(by('graph-image-director-shot-1')).toBeVisible()
    expect(writes).toEqual([3])
    await by('canvas-director-director-1').click()
    await expect(by('director-stage')).toHaveAttribute('data-ready', 'true')
    await by('camera-fov').fill('57')
    await expect(by('director-save-status')).toContainText('已保存')
    await by('director-close').click()
    await expect(by('director-movie-node')).toHaveCount(1)
    await expect(by('board-edge')).toHaveCount(2)
    expect(writes).toEqual([3, 3])
  })
})
