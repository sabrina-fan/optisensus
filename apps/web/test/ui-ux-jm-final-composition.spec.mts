import { expect, test, type Page } from '@playwright/test'
import { syntheticClip } from '../../api/test/support/jm-014-composition-media.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import { LINE, setSegmentReviewScenario, taskItem } from './support/jm-013-segment-review-web-flow.mts'
import {
  composeViaApi,
  createCompositionTask,
  openCompositionTask,
  readTaskVersion,
  reviewClipViaApi,
  uploadClipViaApi,
} from './support/jm-014-composition-web-flow.mts'

async function views(page: Page, state: string) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      if (state === 'film') {
        const player = page.getByTestId('final-preview-player')
        await player.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await expect(player).toBeInViewport({ ratio: 1 })
      }
      await page.screenshot({
        path: test.info().outputPath([state, width, colorScheme].join('-') + '.png'),
        animations: 'disabled',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      const dialog = page.getByRole('dialog', { name: '合成与下载' })
      if (state !== 'film') {
        await expect(dialog).toBeInViewport()
        expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      }
    }
  }
}

async function retryEmpty(page: Page, id: string) {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/tasks/' + id + '/final-compositions',
    async (route) => {
      await pending
      await route.fulfill({ status: 503, json: { message: '读取失败' } })
    },
    { times: 1 },
  )
  await taskItem(page, id).click()
  const trigger = page.getByRole('button', { name: '合成与下载', exact: true })
  try {
    await trigger.press('Enter')
    await expect(page.getByTestId('final-composition-loading')).toBeInViewport()
    await views(page, 'loading')
  } finally {
    release()
  }
  const error = page.getByTestId('final-composition-load-error')
  await expect(error).toBeInViewport()
  await views(page, 'failed')
  await error.getByRole('button', { name: '重试' }).click()
  await expect(page.getByTestId('final-composition-empty')).toBeVisible()
  await expect(page.getByTestId('final-compose-button')).toBeDisabled()
  await expect(page.getByTestId('final-preview-player')).toHaveCount(0)
  await views(page, 'empty')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
}

async function playback(page: Page, id: string) {
  const open = page.getByRole('button', { name: '预览当前成片' })
  const player = page.getByTestId('final-preview-player')
  await open.click()
  await expect(player).toHaveAttribute('data-composition-id', id)
  await player.evaluate(async (el: HTMLVideoElement) => {
    await el.play()
    el.pause()
    el.currentTime = 2
  })
  await expect.poll(() => player.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThan(1)
  await views(page, 'film')
  await expect(player).toHaveJSProperty('currentTime', 2)
  await expect(player).toHaveJSProperty('controls', true)
  await page.getByRole('button', { name: '返回台词' }).click()
  await page.route(
    '**/final-compositions/' + id + '/read-grants',
    (route) => route.fulfill({ status: 403, json: { message: '授权失效' } }),
    { times: 1 },
  )
  await open.click()
  const stage = page.getByRole('region', { name: '分镜预览' })
  await expect(stage.getByRole('alert')).toContainText('成片预览授权失败')
  await expect(page.getByTestId('final-composition-notice')).toContainText('成片预览授权失败')
  await expect(player).toHaveCount(0)
  await open.click()
  await expect(player).toHaveAttribute('data-composition-id', id)
}

test('JM-014 成片读取重试、键盘返回、换宽保留进度与预览撤权', async ({ page }) => {
  const s = await startNarrationWebServices({ media: true, screenshotDir: test.info().outputDir })
  try {
    await configureSegmentReviewBudgets(s)
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.assetsBase])
    await loginNarration(page, s)
    const empty = await createCompositionTask(s, { name: '待合成', segments: [LINE] })
    const task = await createCompositionTask(s, {
      name: '山海之间 · 海岸长镜头与日落时分的灯塔 Lighthouse 2026 纪录片终稿',
      segments: [LINE],
    })
    await uploadClipViaApi(s, task, 0, syntheticClip({ color: 'blue', seconds: 4 }), '蓝色.mp4')
    setSegmentReviewScenario(s, LINE)
    await reviewClipViaApi(s, task, 0)
    const { composition } = await composeViaApi(s, task, await readTaskVersion(s, task))
    const before = submitOperationCount(s)
    const requests: string[] = []
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname
      if (path.includes('/final-compositions')) requests.push(req.method() + ' ' + path.split('/').at(-1))
    })
    await openNarrationPage(page, s, true)
    await retryEmpty(page, empty)
    await openCompositionTask(page, s, task)
    await page.getByRole('button', { name: '合成与下载', exact: true }).click()
    await expect(page.getByTestId('final-license-confirm')).toBeEnabled()
    await views(page, 'ready')
    const preview = page.getByRole('button', { name: '预览成片 v1' })
    await preview.focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: '下载成片 v1' })).toBeFocused()
    await page.keyboard.press('Escape')
    await playback(page, composition.compositionId)
    expect(requests).toEqual([
      'GET final-compositions',
      'GET final-compositions',
      'GET final-compositions',
      'POST read-grants',
      'POST read-grants',
      'POST read-grants',
    ])
    expect(submitOperationCount(s)).toBe(before)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
