import { test, expect, type Page, type Locator } from '@playwright/test'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { setRoutes, type Capture } from './support/ic-013-hypit-routes.mts'
import { openHypit, choosePersonalSource } from './support/ic-013-hypit-flow.mts'
import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import { setupPopostRuntime, IC014_EMAIL } from './support/ic-014-popost-runtime.mts'
import { openPopostPage, setPopostSceneField } from './support/ic-014-popost-ui.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import {
  bindConfigNodeInUi,
  fillRunItem,
  login,
  openImageWorkflowsPage,
} from './support/ic-006-image-workflow-web-flow.mts'

async function shots(page: Page, stage: string, primary: Locator) {
  for (const width of [390, 820, 1440])
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: test.info().outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect.soft(primary).toBeInViewport({ timeout: 600 })
    }
}
function watch(page: Page) {
  const writes: string[] = []
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
      writes.push(new URL(request.url()).pathname)
  })
  return writes
}
test('复刻有片时首屏可编辑，切换主题不重复导入和分析', async ({ page }) => {
  const s = await startWebServices()
  try {
    const capture: Capture = { analyze: [], generate: [], lastProfile: '', popostWrites: 0 }
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platformUrl, s.assets.url])
    await setRoutes(page, s.webBase, capture)
    await openHypit(page, s.apiBase, s.webBase, 'project-tools@example.test', '合成海报')
    await choosePersonalSource(page)
    const video = page.getByTestId('hypit-source-video')
    await expect(video).toBeVisible()
    await video.evaluate(async (el: HTMLVideoElement) => {
      await el.play()
      el.pause()
      el.currentTime = 1.2
    })
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => !el.seeking && el.readyState >= 2))
      .toBe(true)
    const brief = page.getByLabel('改编目标')
    await brief.fill('保留节奏，把色块改为海岸日落。')
    const writes = watch(page)
    await shots(page, 'hypit', brief)
    await page.setViewportSize({ width: 390, height: 844 })
    const tools = page.getByRole('link', { name: '分析设置' })
    const upload = page.getByLabel('上传视频')
    const line = await upload.boundingBox()
    const settings = await tools.boundingBox()
    if (!line || !settings) throw new Error('上传视频或分析设置不可见')
    expect(Math.abs(line.y - settings.y)).toBeLessThan(12)
    await expect(page.getByRole('link', { name: '分析设置' })).toBeVisible()
    await page.getByRole('link', { name: '分析设置' }).click()
    await expect(page.getByRole('heading', { name: '分析设置' })).toBeInViewport()
    const speech = page.getByLabel('转写模型')
    await expect(speech).toBeDisabled()
    await page.getByLabel('抽帧间隔').selectOption('original')
    await page.getByLabel('语音转写').selectOption('zh')
    await expect(speech).toBeEnabled()
    await expect(speech).toHaveValue('hypit-speech')
    await page.getByLabel('目标时长（秒）').fill('11')
    await page.setViewportSize({ width: 390, height: 900 })
    await expect(page.getByLabel('抽帧间隔')).toHaveValue('original')
    await expect(page.getByLabel('目标时长（秒）')).toHaveValue('11')
    await expect(page.getByText(/分析可能计费/)).toBeVisible()
    await page.getByLabel('语音转写').selectOption('')
    await expect(speech).toBeDisabled()
    await expect(brief).toHaveValue('保留节奏，把色块改为海岸日落。')
    expect([...writes, ...blocked, ...capture.analyze, ...capture.generate]).toEqual([])
  } finally {
    await s.close()
  }
})
test('分镜预览跟随编辑，切换镜头不会创建工程或发起渲染', async () => {
  const runtime = await setupPopostRuntime()
  try {
    await runPopostLoggedInFlow({
      runtime,
      email: IC014_EMAIL,
      run: async ({ page }) => {
        await openPopostPage(page, runtime)
        const writes = watch(page)
        await setPopostSceneField(page, 0, 'heading', '山间来信')
        await setPopostSceneField(page, 0, 'body', '沿着石阶走到松林尽头。')
        await setPopostSceneField(page, 0, 'visual', runtime.media.visualVersionId)
        await shots(page, 'popost', page.getByTestId('popost-scene-0-heading'))
        const preview = page.getByRole('region', { name: '分镜草稿预览' })
        await expect(preview).toContainText('山间来信')
        const strip = page.getByRole('group', { name: '选择分镜' })
        await expect(strip).toBeVisible()
        const selected = strip.getByRole('button', { pressed: true })
        await expect(selected).toContainText('山间来信')
        await selected.focus()
        await page.keyboard.press('ArrowRight')
        await expect(selected).toBeFocused()
        await expect(preview).toContainText('02 / 02')
        await page.setViewportSize({ width: 390, height: 900 })
        await expect(selected).toBeFocused()
        await page.getByTestId('popost-scene-1-heading').focus()
        await page.keyboard.type('2')
        await expect(preview).toContainText(await page.getByTestId('popost-scene-1-heading').inputValue())
        await preview.getByRole('button', { name: '上一镜' }).click()
        await expect(preview).toContainText('山间来信')
        await expect(page.getByTestId('popost-scene-0-heading')).toBeInViewport({ timeout: 1000 })
        for (let i = 0; i < 5; i++) await page.getByTestId('popost-add-scene-button').click()
        await selected.press('End')
        await expect(preview).toContainText('07 / 07')
        await expect(selected).toBeFocused()
        const previous = preview.getByRole('button', { name: '上一镜' })
        for (let i = 0; i < 6; i++) await previous.click()
        await expect(preview).toContainText('01 / 07')
        await expect(selected).toBeInViewport()
        await expect(page.getByTestId('popost-scene-0-heading')).toBeInViewport()
        await page.getByTestId('popost-scene-6-heading').scrollIntoViewIfNeeded()
        await selected.click()
        await expect(page.getByTestId('popost-scene-0-heading')).toBeInViewport()
        await page.getByRole('link', { name: '最近工程' }).click()
        await expect(page.getByTestId('popost-projects-panel')).toBeInViewport()
        await expect(page.getByTestId('popost-scene-0-heading')).toHaveValue('山间来信')
        expect(writes).toEqual([])
      },
    })
  } finally {
    await runtime.close()
  }
})
test('图片工作流首屏编辑已绑定项目，检查版本不派单', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    await openImageWorkflowsPage(page, s)
    await bindConfigNodeInUi(page, { ...s.syncTemplate, ...s.syncCanvas, templateName: s.syncTemplate.name })
    await fillRunItem(page, 0, '海岸', { subject: '海边的白色灯塔' })
    const writes = watch(page)
    await shots(page, 'workflow', page.getByTestId('image-workflow-item-label-0'))
    const search = page.getByRole('searchbox', { name: '搜索已绑定模板' })
    await expect(search).toBeVisible()
    await search.fill('不存在的模板')
    await expect(page.getByTestId('image-workflow-binding-item')).toHaveCount(0)
    await search.press('Escape')
    await expect(page.getByTestId('image-workflow-binding-item').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const key = page.getByTestId('image-workflow-idempotency-key')
    await expect(key).toBeHidden()
    await page.getByText('本次请求标识', { exact: true }).click()
    await expect(key).toBeVisible()
    await expect(page.getByTestId('image-workflow-item-label-0')).toHaveValue('海岸')
    expect([...blocked, ...writes]).toEqual([])
    expect(
      s.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations'),
    ).toEqual([])
  } finally {
    await s.close()
  }
})
