import { asRecord, parseCanvas } from '../../lib/canvas-archive-wire.ts'
import { expect, test, type Page } from '@playwright/test'
import { owner, create } from './ic-005-services.mts'
import { startWebServices } from './identity-web-services.mts'
import { blockExternal } from './identity-web-support.mts'
import { login } from './qa-ica-browser.mts'

export let services: Awaited<ReturnType<typeof startWebServices>>
export function fixtures() {
  test.beforeAll(async () => {
    services = await startWebServices()
  })
  test.afterAll(async () => {
    await services?.close()
  })
}
export async function open(page: Page, name: string) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const user = await owner(services.apiBase, name)
  const doc = await create(user, '光影练习', false)
  await login(page, services.webBase, user.headers.Cookie)
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + doc.id)
  await expect(page.getByTestId('board')).toBeVisible()
  return { user, doc, blocked }
}
export async function picture(page: Page, noise = false) {
  const bytes = await page.evaluate((noise) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = noise ? 320 : 821
    const ctx = canvas.getContext('2d')!
    const img = ctx.createImageData(canvas.width, canvas.height)
    let seed = 7
    for (let y = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++) {
        const index = (y * canvas.width + x) * 4
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        const color = noise
          ? [seed >>> 24, (seed >>> 16) & 255, (seed >>> 8) & 255]
          : [30 + Math.floor(x / 4), 30 + Math.floor(y / 4), x < 411 ? (y < 411 ? 200 : 96) : 50]
        img.data.set([...color, 255], index)
      }
    ctx.putImageData(img, 0, 0)
    return canvas.toDataURL().split(',')[1]!
  }, noise)
  const buffer = Buffer.from(bytes, 'base64')
  expect(buffer.length).toBeLessThanOrEqual(512 * 1024)
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 })
  await page.getByRole('button', { name: /导入素材$/u }).click()
  await (await chooser).setFiles({ name: '晨光.png', mimeType: 'image/png', buffer })
  const source = page.getByTestId('board-node').first()
  await expect(source.locator('img')).toBeVisible()
  return source
}
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export async function tool(page: Page, label: string) {
  await page.getByTestId('board-node').first().click({ button: 'right' })
  await button(page, label).click()
  return page.getByRole('dialog', { name: label, exact: true })
}
export async function save(page: Page) {
  const saved = page.waitForResponse((r) => r.url().endsWith('/document') && r.request().method() === 'PUT', {
    timeout: 7000,
  })
  await page.getByTestId('board-save').click()
  expect((await saved).status()).toBe(200)
  await expect(page.getByTestId('board-status')).toContainText('已保存')
  await page.reload()
}
export async function graph(page: Page, nodes: number, edges: number) {
  await expect(page.getByTestId('board-node')).toHaveCount(nodes)
  await expect(page.getByTestId('board-edge')).toHaveCount(edges)
}
export async function read(user: Awaited<ReturnType<typeof owner>>, id: string) {
  const response = await fetch(user.base + '/' + id, { headers: user.headers })
  expect(response.status).toBe(200)
  const data: unknown = await response.json()
  const canvas = parseCanvas(asRecord(data)?.canvas)
  if (!canvas) throw Error('画布回读失败')
  return canvas.document
}
