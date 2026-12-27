import { expect, type Page } from '@playwright/test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
export const indexUrl = pathToFileURL(path.resolve(here, '../index.html')).href
export const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

export interface Watcher {
  errors: string[]
  external: string[]
}

/** 拦截所有非 file:// 请求并记录浏览器错误。 */
export function watchPage(page: Page): Watcher {
  const watcher: Watcher = { errors: [], external: [] }
  page.on('pageerror', (error) => watcher.errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') watcher.errors.push(`console: ${message.text()}`)
  })
  page.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith('file:') && !url.startsWith('data:') && !url.startsWith('blob:')) watcher.external.push(url)
  })
  return watcher
}

export async function openApp(page: Page, options: { theme?: 'light' | 'dark' } = {}) {
  const watcher = watchPage(page)
  if (options.theme) {
    await page.addInitScript((theme) => {
      try {
        localStorage.setItem('optisensus-theme', theme)
      } catch {
        /* file:// 存储不可用时忽略 */
      }
    }, options.theme)
  }
  await page.goto(indexUrl)
  await expect(page.getByRole('button', { name: '画布库', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: /镜头预览，视频节点/ })).toBeVisible()
  return watcher
}

export function node(page: Page, name: string, kindLabel: string) {
  return page.getByRole('group', { name: `${name}，${kindLabel}节点`, exact: true })
}

export function wires(page: Page) {
  return page.locator('#wires path[data-edge]')
}

/** 等待元素的位置与尺寸在两帧之间稳定（面板滑入/视图过渡结束）。 */
export async function waitStable(locator: import('@playwright/test').Locator) {
  await locator.page().waitForFunction(
    (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      const w = window as unknown as { __stable?: { key: string; same: number } }
      const key = [r.x, r.y, r.width, r.height].map((v) => v.toFixed(1)).join(',')
      if (w.__stable && w.__stable.key === key) {
        w.__stable.same += 1
        return w.__stable.same >= 2
      }
      w.__stable = { key, same: 0 }
      return false
    },
    await locator.evaluate((el) => {
      if (!el.id) el.id = 'stable-' + Math.random().toString(36).slice(2)
      return '#' + CSS.escape(el.id)
    }),
    { polling: 60 },
  )
}

export async function dragBy(page: Page, from: { x: number; y: number }, dx: number, dy: number, steps = 8) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx, from.y + dy, { steps })
  await page.mouse.up()
}

export async function dragFromTo(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 10,
) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps })
  await page.mouse.up()
}
