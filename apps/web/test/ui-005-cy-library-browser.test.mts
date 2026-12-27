import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { asRecord } from '../lib/identity-client.ts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startCy002WebServices } from './support/cy-002-library-web-services.mts'
import {
  itemCard,
  loginAndOpenLibrary,
  waitForCompare,
  waitForUpload,
} from './support/cy-002-library-web-flow.mts'

const dir = resolve(root, '.cache/cy-library')
function clip() {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'smptebars=size=640x360:rate=25',
      '-t',
      '1',
      '-c:v',
      'libvpx-vp9',
      '-f',
      'webm',
      'pipe:1',
    ],
    { timeout: 15000 },
  )
}
async function matrix(page: Page, id: string) {
  const target = page.getByTestId(id)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await target.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }))
      if (id === 'library-items-panel') await checkPixels(page)
      await page.screenshot({ path: resolve(dir, id + '-' + colorScheme + '-' + width + '.png') })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    }
  }
}
async function upload(page: Page) {
  await page.getByTestId('upload-book-id').fill('fedcba9876543210')
  const files = [
    { name: '翻书.webm', mimeType: 'video/webm', buffer: clip() },
    { name: '坏片.webm', mimeType: 'video/webm', buffer: Buffer.from('invalid') },
    { name: '损坏.mp4', mimeType: 'video/mp4', buffer: Buffer.from('invalid mp4') },
  ]
  await waitForCompare(page, () => page.getByTestId('library-file-input').setInputFiles(files))
  await waitForUpload(page)
  await expect(page.getByTestId('library-item')).toHaveCount(3)
  await page.getByTestId('library-items-panel').evaluate((e) => e.scrollIntoView({ block: 'center' }))
}
async function checkPixels(page: Page) {
  const frame = itemCard(page, '翻书.webm').getByRole('img')
  await expect(frame).toBeVisible()
  const sample = await frame.evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const ctx = canvas.getContext('2d')!
    return [
      canvas.width,
      canvas.height,
      ...ctx.getImageData(12, 12, 1, 1).data,
      ...ctx.getImageData(200, 12, 1, 1).data,
    ]
  })
  assert.ok(sample[2]! > 140 && sample[6]! > 140 && sample[7]! < 50, JSON.stringify(sample))
}
async function checkLibrary(page: Page) {
  await expect(page.getByTestId('library-items-panel')).toContainText('图书自动选镜仅使用 MP4')
  const good = itemCard(page, '翻书.webm')
  await expect(good).toContainText('未探测')
  await expect(good.getByRole('img', { name: '翻书.webm 首帧' })).toBeVisible()
  const corruptWebm = itemCard(page, '坏片.webm')
  await expect(corruptWebm).toContainText('损坏 · 自动选镜已排除')
  await expect(corruptWebm.getByRole('img')).toHaveCount(0)
  await expect(itemCard(page, '损坏.mp4')).toContainText('损坏 · 自动选镜已排除')
  await matrix(page, 'library-items-panel')
}
async function rejectEditor(page: Page) {
  await page.goto(page.url().replace('/library?', '/editor?'))
  const select = page.getByTestId('editor-source-select')
  const id = await select.getByRole('option', { name: /坏片/ }).getAttribute('value')
  assert.ok(id)
  await select.selectOption(id)
  await page.route('**/editor/init', (route) =>
    route.fulfill({
      status: 422,
      json: { code: 'EDITOR_SOURCE_INVALID', message: '源视频无法解码，请更换素材。' },
    }),
  )
  await page.getByTestId('editor-init-submit').press('Enter')
  const error = page.getByTestId('editor-error')
  await expect(error).toContainText('源视频无法解码')
  await expect(error).toContainText('已保留')
  await expect(error.locator('..')).toBeFocused()
  await expect(error).toBeInViewport()
  await expect(select).toHaveValue(id)
  await matrix(page, 'editor-setup-panel')
  await page.unroute('**/editor/init')
  const good = await select.getByRole('option', { name: /翻书/ }).getAttribute('value')
  assert.ok(good)
  await select.selectOption(good)
  await page.getByTestId('editor-init-fps').fill('25')
  await page.getByTestId('editor-init-frames').fill('25')
  await page.getByTestId('editor-init-submit').click()
  await page.getByTestId('editor-add-replacement').click()
  const replacement = page.getByTestId('editor-replacement-asset')
  await replacement.selectOption(id)
  await page.route('**/editor/revisions', (route) =>
    route.fulfill({ status: 422, json: { message: '替换视频没有可用画面。' } }),
  )
  await page.getByTestId('editor-save').click()
  await expect(error).toContainText('替换视频没有可用画面')
  await expect(error).toBeInViewport()
  await expect(replacement).toHaveValue(id)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await page.screenshot({ path: resolve(dir, 'replacement.png') })
}
async function revoke(page: Page) {
  await page.setViewportSize({ width: 390, height: 500 })
  await page.evaluate(() => window.scrollTo(0, 0))
  const good = itemCard(page, '翻书.webm')
  await expect(good.getByRole('img')).toHaveCount(0)
  const requests: string[] = []
  await page.route('**/sources/*/video', (route) => {
    requests.push(route.request().headers().range ?? '')
    return route.fulfill({ status: 403, json: { message: 'https://invalid.test/?sig=private' } })
  })
  await good.scrollIntoViewIfNeeded()
  await expect(good).toContainText('预览不可用')
  const corruptWebm = itemCard(page, '坏片.webm')
  await expect(corruptWebm).toContainText('损坏 · 自动选镜已排除')
  await expect(corruptWebm.getByRole('img')).toHaveCount(0)
  assert.ok(requests.length > 0)
  for (const range of requests) assert.match(range, /^bytes=0-\d+$/u)
  await expect(good.getByRole('img')).toHaveCount(0)
  assert.ok(!(await page.content()).includes('sig=private'))
  await page.unroute('**/sources/*/video')
}
function rows(value: unknown, key: string) {
  const list = asRecord(value)?.[key]
  assert.ok(Array.isArray(list))
  return list.map(asRecord)
}
async function checkLimits(page: Page) {
  const size = 300 * 1024 * 1024
  await page.route('**/library/items', async (route) => {
    const response = await route.fetch()
    const item = rows(await response.json(), 'items').find((i) => i?.fileName === '翻书.webm')
    assert.ok(item)
    await route.fulfill({ json: { status: 'ok', items: [{ ...item, size }] } })
  })
  await page.route('**/frame-jobs/assets', async (route) => {
    const response = await route.fetch()
    const asset = rows(await response.json(), 'assets').find((a) => a?.name === '翻书.webm')
    const version = asRecord(asset?.currentVersion)
    assert.ok(asset && version)
    await route.fulfill({
      json: { status: 'ok', assets: [{ ...asset, currentVersion: { ...version, byteSize: size } }] },
    })
  })
  const ranges: string[] = []
  await page.route('**/sources/*/video', (route) => {
    ranges.push(route.request().headers().range ?? '')
    return route.fulfill({ status: 200, contentType: 'video/webm', body: clip() })
  })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.reload({ waitUntil: 'networkidle' })
  const good = itemCard(page, '翻书.webm')
  await expect(good).toContainText('等待预览')
  assert.equal(ranges.length, 0)
  await good.scrollIntoViewIfNeeded()
  await expect(good).toContainText('预览不可用')
  assert.deepEqual(ranges, ['bytes=0-524287'])
  await expect(good.getByRole('img')).toHaveCount(0)
  await page.unroute('**/sources/*/video')
}
test('UI-005 素材库授权首帧、未探测与工程选片拒绝', async (t) => {
  await mkdir(dir, { recursive: true })
  const s = await startCy002WebServices()
  t.after(() => s.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } })
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked)
  await loginAndOpenLibrary(page, s)
  await upload(page)
  await page.screenshot({ path: resolve(dir, 'observed.png') })
  await checkLibrary(page)
  await revoke(page)
  await checkLimits(page)
  assert.equal(blocked.length, 0)
  await page.route(s.platform.url + '/v1/cos/grants/**', (route) => route.continue())
  await rejectEditor(page)
  assert.equal(blocked.length, 0)
})
