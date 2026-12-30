import { expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { root } from './identity-fixtures.mts'
import { createSessionAccount, inviteMember, acceptInvitation } from './permissions-web-api.mts'
import { openEditor, initializeRevisionZero, waitReadyPreview, seekVideo } from './cy-001-editor-flow.mts'
import type { EditorWebServices } from './editor-web-services.mts'

const capture = (page: Page, name: string) =>
  page.screenshot({
    path: resolve(root, '.scratch/delivery/evidence/CY-LAYER-REPLACE', name + '.png'),
    animations: 'disabled',
  })

async function checkViewer(page: Page, s: EditorWebServices) {
  const viewer = await createSessionAccount(s.apiBase, 'layer-viewer@example.test', '剪辑审阅者')
  const invitation = await inviteMember(s.apiBase, s.cookie, s.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(s.apiBase, viewer.cookie, invitation)
  const separator = viewer.cookie.indexOf('=')
  await page.context().clearCookies()
  await page.context().addCookies([
    {
      name: viewer.cookie.slice(0, separator),
      value: viewer.cookie.slice(separator + 1).split(';')[0]!,
      url: s.webBase,
    },
  ])
  await page.reload()
  await expect(page.getByTestId('editor-draft-readonly')).toBeVisible()
  for (const id of ['editor-save', 'editor-add-replacement', 'editor-export-create'])
    await expect(page.getByTestId(id)).toHaveCount(0)
  await expect(page.getByTestId('editor-layer-catalog').getByRole('radio').first()).toBeDisabled()
  await capture(page, 'viewer')
}

export async function checkLayers(page: Page, s: EditorWebServices) {
  await openEditor(page, s)
  await initializeRevisionZero(page)
  await waitReadyPreview(page)
  const radios = page.getByTestId('editor-layer-catalog').getByRole('radio')
  const overlays = page.getByTestId('editor-preview-overlay')
  const revision = page.getByTestId('editor-current-revision')
  await expect(radios).toHaveCount(3)
  for (const [i, key] of ['video-main/main', 'scene-art/main', 'video-main/copy-1'].entries()) {
    await radios.nth(i).press('Space')
    await page.getByTestId('editor-add-replacement').press('Enter')
    await expect(page.getByTestId('editor-replacement-layer').nth(i)).toHaveValue(key)
    await page.getByTestId('editor-replacement-from').nth(i).fill('12')
    await page.getByTestId('editor-replacement-to').nth(i).fill('36')
  }
  await page.getByTestId('editor-replacement-asset').last().selectOption(s.sourceAssetId)
  await page.getByLabel('指定视频选段').check()
  await page.getByLabel('入点帧').fill('3')
  await page.getByLabel('源总帧数').fill('9')
  await page.getByRole('combobox', { name: '片尾' }).selectOption('hold')
  await page.getByTestId('editor-replacement-focus-x').nth(1).press('Home')
  await seekVideo(page, 0.5, 15)
  await expect(overlays).toHaveCount(3)
  await expect(overlays.nth(1)).toHaveAttribute('data-focus-x', '0')
  await capture(page, 'draft')
  await page.getByTestId('editor-save').click()
  await expect(revision).toHaveAttribute('data-revision', '1')
  await page.reload()
  await waitReadyPreview(page)
  await seekVideo(page, 0.5, 15)
  await expect(overlays).toHaveCount(3)
  const video = page.getByTestId('editor-preview-replacement-video')
  await expect.poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime)).toBeCloseTo(6 / 30, 3)
  await seekVideo(page, 1, 30)
  await expect.poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime)).toBeCloseTo(8 / 30, 3)
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(overlays).toHaveCount(3)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await capture(page, 'saved-' + width + '-' + colorScheme)
    }
  }
  await page.getByTestId('editor-remove-replacement').nth(1).press('Enter')
  await expect(overlays).toHaveCount(2)
  await page.getByTestId('editor-save').click()
  await expect(revision).toHaveAttribute('data-revision', '2')
  await page.reload()
  await waitReadyPreview(page)
  await seekVideo(page, 0.5, 15)
  await expect(overlays).toHaveCount(2)
  await expect(overlays.last()).toHaveAttribute('data-instance', 'copy-1')
  await capture(page, 'restored')
  await checkViewer(page, s)
}
