import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'

let services: NarrationWebServices
const dir = '../../.cache/ui-006'
test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.cache/ui-006',
    batch: 'ui006jm',
    label: 'UI-006',
    media: true,
  })
})
test.afterAll(async () => {
  await services?.close()
})

async function open(page: Page, writable = true) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  await loginNarration(page, services, writable ? services.email : services.viewerEmail)
  await openNarrationPage(page, services, writable)
  return blocked
}

test('即梦 · 新建草稿分镜随文案和键盘选段同步，不产生生成请求', async ({ page }) => {
  const blocked = await open(page)
  const submitted: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/generation/')) submitted.push(r.method())
  })
  await page.getByTestId('narration-task-new').click()
  await page.getByTestId('narration-task-name').fill('风过山谷')
  const script = page.getByTestId('narration-task-script')
  await script.fill('清晨的风穿过山谷。\n\n阳光落在远处的山脊上。')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: dir + '/draft.png' })
  const preview = page.getByTestId('jm-preview-line')
  await expect(preview).toHaveText('清晨的风穿过山谷。')
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.focus()
  await page.keyboard.press('Enter')
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(preview).toHaveText('阳光落在远处的山脊上。')
  await script.fill('新的第一段')
  await expect(preview).toHaveText('新的第一段')
  await expect(second).toHaveCount(0)
  expect(submitted).toEqual([])
  expect(blocked).toEqual([])
})

test('授权列表加载失败后保留输入，重试不新建任务', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await loginNarration(page, services)
  await page.route(
    '**/jm/models',
    (route) => route.fulfill({ status: 503, json: { message: '服务暂不可用' } }),
    { times: 1 },
  )
  await openNarrationPage(page, services, true)
  await expect(page.getByTestId('narration-load-error')).toBeVisible()
  const script = page.getByTestId('narration-task-script')
  await script.fill('重试时保留这段台词。')
  await page.getByRole('button', { name: '重新加载任务与授权' }).click()
  await expect(page.getByTestId('narration-model-list')).toBeVisible()
  await expect(script).toHaveValue('重试时保留这段台词。')
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  expect(blocked).toEqual([])
})

test('只读入口可折叠侧栏并查看授权，不能写任务或派单', async ({ page }) => {
  const blocked = await open(page, false)
  await expect(page.getByTestId('narration-task-new')).toBeDisabled()
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await expect(page.getByTestId('narration-task-generate')).toBeDisabled()
  await page.getByRole('button', { name: /折叠任务/u }).click()
  await page.getByRole('button', { name: /展开任务/u }).click()
  await page.getByRole('link', { name: '模型授权', exact: true }).click()
  await expect(page.getByTestId('narration-models-panel')).toBeInViewport()
  expect(blocked).toEqual([])
})

test('制作台双主题、桌面和窄屏保留输入选段，减少动态效果下可键盘操作', async ({ page }) => {
  const blocked = await open(page)
  await page.getByTestId('narration-task-name').fill('海岸漫游')
  await page.getByTestId('narration-task-script').fill('天边刚泛起鱼肚白。\n沿着海岸，去看第一道晨光。')
  const second = page.getByRole('button', { name: '预览第 2 段' })
  await second.focus()
  await page.keyboard.press('Space')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme: theme,
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(second).toBeFocused()
      await expect(second).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('jm-preview-line')).toHaveText('沿着海岸，去看第一道晨光。')
      await expect(second).toHaveCSS('outline-style', 'solid')
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBeLessThanOrEqual(1)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: dir + '/' + theme + '-' + width + '.png' })
      if (width === 390) {
        await second.scrollIntoViewIfNeeded()
        await page.screenshot({ path: dir + '/' + theme + '-cues.png' })
      }
    }
  }
  expect(blocked).toEqual([])
})
