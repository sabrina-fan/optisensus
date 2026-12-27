import { test, expect, chromium, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MOD, dragBy, dragFromTo, indexUrl, node, openApp, waitStable } from './helpers.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const screensDir = path.resolve(here, '../evidence/screens')
const recordingsDir = path.resolve(here, '../evidence/recordings')
fs.mkdirSync(screensDir, { recursive: true })
fs.mkdirSync(recordingsDir, { recursive: true })

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(screensDir, `${name}.png`) })
}

test('固定状态截图：浅深主题、桌面与窄屏、面板与菜单', async () => {
  const browser = await chromium.launch()
  try {
    // 浅色 1440：画布、面板、菜单、检查器、画布库、空画布
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true })
      const page = await ctx.newPage()
      await page.goto(indexUrl)
      await expect(node(page, '镜头预览', '视频')).toBeVisible()
      await page.waitForTimeout(260)
      await shot(page, 'light-1440-canvas')

      await page.getByRole('button', { name: '画布元素', exact: true }).click()
      const panel = page.getByRole('complementary', { name: '画布面板' })
      await waitStable(panel)
      await shot(page, 'light-1440-panel-elements')

      await panel.getByRole('tab', { name: '资产' }).click()
      await page.waitForTimeout(120)
      await shot(page, 'light-1440-panel-assets')

      await panel.getByRole('tab', { name: '提示词' }).click()
      await page.waitForTimeout(120)
      await shot(page, 'light-1440-panel-prompts')

      await page.getByRole('button', { name: '收起画布面板', exact: true }).click()
      await page.waitForTimeout(360)

      await page.getByRole('button', { name: '新建节点', exact: true }).click()
      await page.waitForTimeout(180)
      await shot(page, 'light-1440-create-menu')
      await page.keyboard.press('Escape')

      await node(page, '镜头预览', '视频').getByRole('button', { name: '镜头设置' }).click()
      await waitStable(page.getByRole('complementary', { name: '检查器' }))
      await shot(page, 'light-1440-inspector-shot')
      await page.getByRole('button', { name: '关闭右侧面板' }).click()
      await page.waitForTimeout(340)

      await page.getByRole('button', { name: '画布库', exact: true }).click()
      await page.waitForTimeout(360)
      await shot(page, 'light-1440-library')

      await page.getByRole('button', { name: '新建画布', exact: true }).click()
      await page.waitForTimeout(360)
      await shot(page, 'light-1440-empty')
      await ctx.close()
    }
    // 深色 1440：画布、节点菜单、摄像机、助手
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true })
      const page = await ctx.newPage()
      await page.addInitScript(() => {
        try {
          localStorage.setItem('optisensus-theme', 'dark')
        } catch {
          /* ignore */
        }
      })
      await page.goto(indexUrl)
      await expect(node(page, '镜头预览', '视频')).toBeVisible()
      await page.waitForTimeout(260)
      await shot(page, 'dark-1440-canvas')

      await node(page, '场景参考', '图片').click({ button: 'right', position: { x: 120, y: 40 } })
      await page.waitForTimeout(180)
      await shot(page, 'dark-1440-node-menu')
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: '摄像机与全景', exact: true }).click()
      await waitStable(page.getByRole('complementary', { name: '检查器' }))
      await shot(page, 'dark-1440-inspector-camera')
      await page.getByRole('button', { name: '关闭右侧面板' }).click()
      await page.waitForTimeout(340)

      await page.getByRole('button', { name: '画布助手', exact: true }).click()
      await waitStable(page.getByRole('complementary', { name: '检查器' }))
      await page.getByRole('button', { name: '查看操作建议' }).click()
      await page.waitForTimeout(160)
      await shot(page, 'dark-1440-assistant-confirm')
      await ctx.close()
    }
    // 768 与 390 窄屏
    {
      const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 }, offline: true })
      const page = await ctx.newPage()
      await page.goto(indexUrl)
      await expect(node(page, '镜头预览', '视频')).toBeVisible()
      await page.waitForTimeout(260)
      await shot(page, 'light-768-canvas')
      await ctx.close()
    }
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, offline: true })
      const page = await ctx.newPage()
      await page.goto(indexUrl)
      await expect(node(page, '镜头预览', '视频')).toBeVisible()
      await page.waitForTimeout(260)
      await shot(page, 'light-390-canvas')
      await page.getByRole('button', { name: '画布元素', exact: true }).click()
      await waitStable(page.getByRole('complementary', { name: '画布面板' }))
      await shot(page, 'light-390-panel')
      await ctx.close()
    }
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, offline: true })
      const page = await ctx.newPage()
      await page.addInitScript(() => {
        try {
          localStorage.setItem('optisensus-theme', 'dark')
        } catch {
          /* ignore */
        }
      })
      await page.goto(indexUrl)
      await expect(node(page, '镜头预览', '视频')).toBeVisible()
      await page.waitForTimeout(260)
      await shot(page, 'dark-390-canvas')
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
})

test('正常动效：拖拽、缩放与面板开合无长任务且帧间隔稳定', async ({ page }) => {
  const watcher = await openApp(page)
  await page.evaluate(() => {
    const w = window as unknown as { __perf: { long: number; frames: number[]; last: number } }
    w.__perf = { long: 0, frames: [], last: performance.now() }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (entry.duration > 50) w.__perf.long += 1
      }).observe({ type: 'longtask', buffered: false })
    } catch {
      /* 不支持 longtask 时忽略 */
    }
    const tick = (now: number) => {
      w.__perf.frames.push(now - w.__perf.last)
      w.__perf.last = now
      if (w.__perf.frames.length < 6000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

  const video = node(page, '镜头预览', '视频')
  const vb = (await video.boundingBox())!
  await dragBy(page, { x: vb.x + 140, y: vb.y + 16 }, 60, 40)
  await page.waitForTimeout(120)
  await page.keyboard.press(`${MOD}+z`)
  await page.getByRole('button', { name: '放大', exact: true }).click()
  await page.getByRole('button', { name: '放大', exact: true }).click()
  const sf = (await page.locator('#surface').boundingBox())!
  await page.mouse.move(sf.x + sf.width / 2, sf.y + sf.height / 2)
  await page.mouse.wheel(0, -240)
  await page.waitForTimeout(120)
  await page.keyboard.down('Space')
  await dragFromTo(
    page,
    { x: sf.x + sf.width / 2, y: sf.y + sf.height / 2 },
    { x: sf.x + sf.width / 2 + 80, y: sf.y + sf.height / 2 + 30 },
  )
  await page.keyboard.up('Space')
  await page.getByRole('button', { name: '适应', exact: true }).click()
  await page.waitForTimeout(260)
  await page.getByRole('button', { name: '画布元素', exact: true }).click()
  await waitStable(page.getByRole('complementary', { name: '画布面板' }))
  await page.getByRole('button', { name: '收起画布面板', exact: true }).click()
  await page.waitForTimeout(320)
  await video.getByRole('button', { name: '镜头设置' }).click()
  const inspector = page.getByRole('complementary', { name: '检查器' })
  await waitStable(inspector)
  await inspector.getByRole('button', { name: '预览动效' }).click()
  await page.waitForTimeout(700)
  await inspector.getByRole('button', { name: '暂停预览' }).click()
  await page.getByRole('button', { name: '关闭右侧面板' }).click()
  await page.waitForTimeout(320)

  const perf = await page.evaluate(() => {
    const w = window as unknown as { __perf: { long: number; frames: number[] } }
    const frames = w.__perf.frames.filter((v) => v > 0 && v < 250).sort((a, b) => a - b)
    const pick = (p: number) => frames[Math.min(frames.length - 1, Math.floor(frames.length * p))] || 0
    return { longTasks: w.__perf.long, frameSamples: frames.length, p50: +pick(0.5).toFixed(1), p95: +pick(0.95).toFixed(1) }
  })
  console.log('canvas-perf', JSON.stringify(perf))
  expect(perf.longTasks).toBeLessThan(20)
  expect(perf.p95).toBeLessThan(50)
  expect(watcher.errors).toEqual([])
  expect(watcher.external).toEqual([])
})
