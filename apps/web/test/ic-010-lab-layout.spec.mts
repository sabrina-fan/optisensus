import { expect, type Page } from '@playwright/test'
import { test } from './support/project-page-site.mts'
import { syntheticCanvasDocument } from '../app/ic-010/assistant-lab/assistant-types.ts'

const name = '雾中旅程 第1234567890幕 Scene-' + 'LONG_TITLE'.repeat(6)
const date = '2026-01-01T00:00:00Z'
const canvas = {
  id: 'scene',
  name,
  version: 1,
  status: 'active',
  createdAt: date,
  updatedAt: date,
  deletedAt: null,
  document: syntheticCanvasDocument(),
}
async function open(page: Page, url: string, role = 'ic-user-a') {
  const stats = { status: 200, writes: 0 }
  const root = url + '/api/ic/canvas/space/canvases'
  await page.context().addCookies([{ url, name: 'better-auth.session_token', value: role }])
  page.on('request', (request) => {
    if (request.method() !== 'GET') stats.writes++
  })
  await page.route(root, (r) =>
    stats.status === 200
      ? r.fulfill({ json: { status: 'ok', canvases: [canvas] } })
      : r.fulfill({ status: stats.status, json: { message: '画布无法访问', code: 'ACCESS_ERROR' } }),
  )
  await page.route(root + '/scene', (r) => r.fulfill({ json: { status: 'ok', canvas } }))
  await page.goto(url + '/ic-010/assistant-lab?workspaceId=space', { waitUntil: 'networkidle' })
  await expect(page.getByTestId('canvas-name')).toHaveText(name)
  return stats
}
test('IC-010 复核画布时区分短暂故障和撤权，恢复不重派，撤权清除已读作品', async ({ page, site }) => {
  const state = await open(page, site.url)
  const refresh = page.getByTestId('canvas-refresh')
  const input = page.getByTestId('assistant-message')
  await input.fill('未提交的草稿')
  state.status = 503
  await refresh.press('Enter')
  await expect(page.getByTestId('canvas-error')).toBeVisible()
  await expect(input).toHaveValue('未提交的草稿')
  state.status = 200
  await refresh.press('Enter')
  await expect(page.getByTestId('canvas-error')).toHaveCount(0)
  await expect(input).toHaveValue('未提交的草稿')
  state.status = 403
  await refresh.press('Enter')
  await expect(page.getByTestId('canvas-error')).toBeVisible()
  await expect(page.getByTestId('canvas-name')).toHaveCount(0)
  await expect(page.getByTestId('canvas-select')).not.toContainText(name)
  await expect(page.getByTestId('canvas-create')).toBeDisabled()
  await expect(page.getByTestId('grant-create')).toHaveCount(0)
  await expect(page.getByTestId('assistant-run')).toBeDisabled()
  await expect(input).toHaveValue('')
  await expect(refresh).toBeFocused()
  expect(state.writes).toBe(0)
})

test('IC-010 长名换行，窄屏可直接写消息，键盘查看节点后返回，调整宽度保留草稿', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await open(page, site.url)
  const input = page.getByTestId('assistant-message')
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await expect.soft(input).toBeInViewport({ timeout: 1000 })
  await input.fill('继续创作')
  const toggle = page.getByText('节点与连线', { exact: true })
  await toggle.press('Enter')
  await expect(page.getByTestId('canvas-nodes')).toBeVisible()
  await toggle.press('Enter')
  await expect(toggle).toBeFocused()
  await expect(page.getByTestId('canvas-nodes')).toBeHidden()
  for (const width of [820, 1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(input).toHaveValue('继续创作')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  }
  await page.addStyleTag({ content: '*{font-family:monospace !important}' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  expect(state.writes).toBe(0)
})
