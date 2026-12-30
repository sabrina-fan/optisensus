import { videoBill } from './support/jm-cny-gateway.mts'
import { expect, test, type Page, type Locator } from '@playwright/test'
import { syntheticClip } from '../../api/test/support/jm-014-composition-media.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import {
  createGenerationTaskViaApi,
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  WEB_GEN_PROFILE,
} from './support/jm-010-generation-web-flow.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import { uploadClipViaApi } from './support/jm-014-composition-web-flow.mts'

test.use({ actionTimeout: 6000 })
const before = process.env.JM_VISUAL_PHASE === 'before'
async function captureVideo(page: Page) {
  const root = process.env.JM_VISUAL_OUTPUT_ROOT
  if (!root) return
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const video = page.getByRole('region', { name: '分镜预览' }).locator('video')
    if (before)
      await page
        .getByTestId('segment-preview-player-1')
        .locator('video')
        .evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }))
    else await expect(video).toBeInViewport()
    await expect(
      before ? page.getByTestId('segment-preview-player-1').locator('video') : video,
    ).toBeInViewport()
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await page.screenshot({
        path: root + '/player-' + width + '-' + theme + '.png',
        animations: 'disabled',
      })
    }
  }
}
test('点击试看后单次授权播放当前片段，切段清屏且零派单', async ({ page }, info) => {
  const s = await startNarrationWebServices({
    bill: videoBill(),
    batch: 'jmplayer',
    screenshotDir: info.outputDir,
    media: true,
    partSizeBytes: 1048576,
  })
  try {
    seedGenerationWebProfiles(s)
    await seedGenerationWebUsage(s)
    const id = await createGenerationTaskViaApi(s, {
      name: '合成测试 · 蓝色画面与测试音',
      profileKey: WEB_GEN_PROFILE,
      segments: [
        { text: '第一段，检查开场。', duration: 5 },
        { text: '第二段，核对蓝色画面和测试音。', duration: 5 },
      ],
    })
    await uploadClipViaApi(s, id, 1, syntheticClip({ color: 'blue', seconds: 4 }), '蓝色测试片.mp4')
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.assetsBase])
    await loginNarration(page, s)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(s.webBase + '/workbench/jm?projectId=' + s.projectId + '&workspaceId=' + s.workspaceId, {
      waitUntil: 'networkidle',
    })
    await page.locator('[data-task-id="' + id + '"][data-testid="narration-task-item"]').click()
    await expect(page.getByTestId('segment-preview-button-1')).toBeEnabled()
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST') writes.push(new URL(r.url()).pathname)
    })
    await page.getByRole('button', { name: /^预览第 2 段/u }).click()
    await expect(page.getByTestId('narration-notice')).not.toHaveAttribute('data-tone', 'error')
    if (!before) {
      await verifyPreviewControls(page)
      await page.getByRole('button', { name: '试看本段' }).press('Enter')
    }
    const open = before
      ? page.getByTestId('segment-preview-button-1')
      : page.getByRole('button', { name: '播放第 2 段' })
    await expect(open).toBeEnabled()
    expect(writes).toEqual([])
    await open.press('Enter')
    const video = before
      ? page.getByTestId('segment-preview-player-1').locator('video')
      : page.getByRole('region', { name: '分镜预览' }).locator('video')
    await verifyPlayback(page, video)
    expect(writes).toEqual([expect.stringMatching(/\/read-grants$/u)])
    expect(submitOperationCount(s)).toBe(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function verifyPlayback(page: Page, video: Locator) {
  await expect(video).toBeVisible()
  await video.evaluate(async (el: HTMLVideoElement) => {
    el.muted = true
    await el.play()
  })
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(1)
  await video.evaluate((el: HTMLVideoElement) => el.pause())
  await captureVideo(page)
  if (!before) {
    await page.getByLabel('当前分镜').selectOption('0')
    await expect(video).toHaveCount(0)
    await expect(page.getByText('本段暂无视频')).toBeVisible()
    await page.getByLabel('当前分镜').selectOption('1')
    await expect(video).toHaveCount(0)
  }
}
async function verifyPreviewControls(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const settings = page.getByText('人物、音色与画面设置', { exact: true })
  await expect(page.getByTestId('narration-library-select')).toBeHidden()
  await settings.press('Enter')
  await expect(page.getByTestId('narration-library-select')).toBeVisible()
  await settings.press('Escape')
  await expect(settings).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  const expand = page.getByRole('button', { name: '试看本段' })
  await expand.press('Enter')
  const clip = page.getByRole('button', { name: '播放第 2 段' })
  await expect(clip).toBeVisible()
  await clip.press('Escape')
  await expect(expand).toBeFocused()
  await expect(clip).toBeHidden()
}
