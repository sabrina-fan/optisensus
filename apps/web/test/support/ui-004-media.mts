import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { ffmpegPathForTests } from '../../../api/test/support/hypit-fixtures.mts'

function clip(png?: string) {
  const args = png
    ? [
        '-i',
        'pipe:0',
        '-vf',
        'zoompan=z=1+on/400:d=48:s=384x216:fps=24',
        '-c:v',
        'libvpx',
        '-pix_fmt',
        'yuv420p',
        '-f',
        'webm',
      ]
    : [
        '-f',
        'lavfi',
        '-i',
        'anoisesrc=color=pink:duration=2:sample_rate=12000:seed=3',
        '-af',
        'afade=in:d=1,afade=out:st=1:d=1',
        '-f',
        'wav',
      ]
  return execFileSync(ffmpegPathForTests(), ['-loglevel', 'error', ...args, 'pipe:1'], {
    timeout: 10000,
    input: png ? Buffer.from(png.split(',')[1]!, 'base64') : undefined,
  })
}
async function drop(page: Page, content: Buffer, video: boolean) {
  const file = await page.evaluateHandle(
    ({ bytes, video }) => {
      const data = new DataTransfer()
      data.items.add(
        new File([new Uint8Array(bytes)], video ? '镜头预览.webm' : '海浪.wav', {
          type: video ? 'video/webm' : 'audio/wav',
        }),
      )
      return data
    },
    { bytes: [...content], video },
  )
  const board = page.getByTestId('board')
  const rect = await board.boundingBox()
  await board.dispatchEvent('drop', {
    clientX: rect!.x + (video ? 665 : 100),
    clientY: rect!.y + 560,
    dataTransfer: file,
  })
  await file.dispose()
  const media = board.locator(video ? 'video' : 'audio')
  await expect.poll(() => media.evaluate((el: HTMLMediaElement) => el.readyState)).toBeGreaterThanOrEqual(2)
}
export async function mediaScene(page: Page, evidence: string) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const board = page.getByTestId('board')
  const image = board.getByRole('img', { name: '海岸.png' })
  await page.getByTestId('theme-toggle').first().click()
  await button('适应').click()
  await drop(page, clip(await image.evaluate((e: HTMLImageElement) => e.src)), true)
  await drop(page, clip(), false)
  await button('适应').click()
  await image.click()
  await button('新建节点').click()
  await page.screenshot({ path: resolve(evidence, 'media-menu.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.screenshot({ path: resolve(evidence, 'media.png'), animations: 'disabled' })
  await expect(board.getByText(/65 mm.*5.6/u)).toBeVisible()
  await expect(board.getByLabel('音频波形')).toBeVisible()
  await highlight(page)
  await interruptDrag(page)
  await image.click()
  await interactions(page, evidence)
  await page.reload()
}
export async function destinations(page: Page, evidence: string) {
  const url = page.url()
  await page.getByRole('button', { name: '创作工具' }).click()
  await page.getByRole('button', { name: '交付归档', exact: true }).click()
  await expect(page.getByTestId('delivery-panel')).toHaveAttribute('data-workbench', 'ic')
  await expect(page.getByTestId('delivery-project-select')).toContainText('海岸长片')
  await expect(page.getByTestId('delivery-archive-count')).toBeVisible()
  await page.screenshot({ path: resolve(evidence, 'delivery.png') })
  await page.getByRole('link', { name: /工程剪辑 · 选择 CY/u }).click()
  await page
    .getByRole('link', { name: /进入剪辑/u })
    .first()
    .click()
  await expect(page.getByTestId('editor-project-name')).toHaveText('剪辑工程')
  await page.screenshot({ path: resolve(evidence, 'cut.png') })
  await page.goto(url)
}
async function interactions(page: Page, evidence: string) {
  const board = page.getByTestId('board')
  const button = (name: string) => board.getByRole('button', { name, exact: true })
  const nodes = board.getByTestId('board-node')
  const video = board.locator('video')
  for (const player of [video, board.locator('audio')]) {
    if (player === video) await button('播放镜头预览.webm').press('Enter')
    else
      await player.evaluate(async (el: HTMLMediaElement) => {
        el.muted = true
        await el.play()
      })
    await expect.poll(() => player.evaluate((el: HTMLMediaElement) => el.currentTime)).toBeGreaterThan(0)
    await player.evaluate((el: HTMLMediaElement) => el.pause())
  }
  const download = page.waitForEvent('download')
  await nodes.nth(2).getByRole('link', { name: '下载素材' }).click()
  expect((await download).suggestedFilename()).toBe('海岸.png')
  await button('连线').click()
  await nodes.nth(2).locator('header').click()
  await expect(board.getByTestId('link-preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(board.getByTestId('link-preview')).toHaveCount(0)
  await expect(board.getByTestId('board-edge')).toHaveCount(1)
  await button('连线').click()
  await nodes.nth(2).locator('header').click()
  await nodes.nth(3).locator('header').click()
  const edges = board.getByTestId('board-edge')
  await expect(edges).toHaveCount(2)
  const colors = await edges.evaluateAll((els) => els.map((el) => getComputedStyle(el).stroke))
  expect(new Set(colors).size).toBe(2)
  await page.mouse.move(20, 150)
  await page.screenshot({ path: resolve(evidence, 'preview.png'), animations: 'disabled' })
  await page.getByTestId('theme-toggle').first().click()
  await page.getByTestId('theme-toggle').first().click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await button('适应').click()
    await layout(page)
    if (width === 390) await expand(page, evidence)
    await page.screenshot({
      path: resolve(evidence, 'preview-dark-' + width + '.png'),
      animations: 'disabled',
    })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

async function highlight(page: Page) {
  const board = page.getByTestId('board')
  const mode = board.getByRole('button', { name: '高亮', exact: true })
  await mode.click()
  await board.getByRole('button', { name: '高亮视频类节点' }).press('Enter')
  await page.mouse.move(4, 120)
  const nodes = board.getByTestId('board-node')
  await expect(nodes.first()).toHaveCSS('opacity', '0.35')
  await expect(nodes.nth(3)).toHaveCSS('opacity', '1')
  await mode.click()
  await expect(nodes.first()).toHaveCSS('opacity', '1')
}
async function expand(page: Page, evidence: string) {
  const button = page.getByRole('button', { name: '放大预览' })
  await button.press('Enter')
  const viewer = page.getByRole('dialog', { name: '素材预览' })
  await expect(viewer.locator('video')).toBeVisible()
  await expect.poll(() => viewer.locator('video').evaluate((el: HTMLVideoElement) => el.videoWidth)).toBe(384)
  await page.screenshot({ path: resolve(evidence, 'zoom-390.png') })
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(button).toBeFocused()
}

async function layout(page: Page) {
  const bounds = await page.evaluate(() => {
    const rect = (el: Element | null) => el!.getBoundingClientRect()
    const top = rect(document.querySelector('header'))
    const surface = rect(document.querySelector('[data-testid="board"]'))
    return {
      width: innerWidth,
      topbar: top.height,
      tools: surface.top - top.bottom,
      surface: surface.height,
      bottom: surface.bottom,
      viewport: innerHeight,
    }
  })
  console.log('layout', JSON.stringify(bounds))
  expect(bounds.tools).toBeLessThanOrEqual(54)
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewport)
}
async function interruptDrag(page: Page) {
  const node = page.getByTestId('board-node').first()
  const before = await node.boundingBox()
  const x = before!.x + 48,
    y = before!.y + 16
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 73, { steps: 4 })
  await expect.poll(async () => (await node.boundingBox())!.x).toBeGreaterThan(before!.x + 40)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(() => node.boundingBox()).toEqual(before)
}
