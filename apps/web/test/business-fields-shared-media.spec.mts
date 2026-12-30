import { expect, test } from '@playwright/test'
import {
  origin,
  setupOriginalAudio,
  setupOriginalWorkbenches,
  setupPersonalMedia,
  setupProxyPanel,
} from './business-fields-shared-media-fixture.mts'
import { setupBundleShelf, setupDraftReferences } from './business-fields-shared-media-reference-fixture.mts'

test('SH-002 代理待处理时不加载媒体，就绪后浏览器只读取签发的代理', async ({ page }, info) => {
  const { mount, url, writes, reads } = await setupProxyPanel(page)
  await page.goto(origin)
  await mount()
  const ensure = page.getByRole('button', { name: '获取代理' })
  await ensure.click()
  await expect(page.getByTestId('preview-pending-note')).toBeVisible()
  expect(reads).toEqual([])
  await ensure.click()
  const video = page.getByTestId('preview-video')
  await expect(video).toHaveAttribute('data-metadata', 'true')
  await expect(video).toHaveJSProperty('videoWidth', 320)
  await video.evaluate(async (node: HTMLVideoElement) => {
    node.muted = true
    await node.play()
  })
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeGreaterThan(0)
  await video.evaluate((node: HTMLVideoElement) => node.pause())
  await expect(page.getByTestId('preview-export-note')).toHaveAttribute('data-original-version', 'v1')
  expect(writes).toEqual([{}, {}])
  expect([...new Set(reads)]).toEqual(['GET ' + url])
  await page.getByTestId('preview-player').screenshot({ path: info.outputPath('proxy.png') })
})

test('SH-002 原件和个人音频分别申请预览授权，错版回执不加载', async ({ page }) => {
  const { mount, original, current, stale, writes, reads } = await setupOriginalAudio(page)
  await page.goto(origin)
  await mount()
  await expect(page.getByRole('alert')).toContainText('预览授权与素材版本不匹配')
  await page.getByRole('button', { name: '查看音频' }).click()
  await expect(page.locator('audio')).toHaveCount(2)
  for (const audio of await page.locator('audio').all())
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.duration)).toBeCloseTo(0.2)
  expect(writes).toHaveLength(3)
  for (const path of [current, stale, original])
    expect(writes).toContainEqual([origin + path, { purpose: 'preview' }])
  expect([...new Set(reads)].sort()).toEqual([
    'GET https://media.test/clip',
    'GET https://media.test/current',
  ])
})

test('SH-002 个人素材图片、音频和视频按条目签发并原生读取', async ({ page }, info) => {
  const { mount, files, writes, reads } = await setupPersonalMedia(page)
  await page.goto(origin)
  await mount()
  await expect(page.getByTestId('personal-asset-image')).toHaveAttribute('data-version-id', 'v2')
  await expect(page.getByTestId('personal-asset-video')).toHaveAttribute('data-version-id', 'v2')
  await expect(page.getByTestId('personal-asset-image')).toHaveJSProperty('naturalWidth', 96)
  await expect
    .poll(() => page.getByTestId('personal-asset-audio').evaluate((el: HTMLAudioElement) => el.duration))
    .toBeCloseTo(0.2)
  await expect(page.getByTestId('personal-asset-video')).toHaveJSProperty('videoWidth', 320)
  expect(writes).toHaveLength(files.length)
  for (const file of files) expect(writes).toContainEqual([file.endpoint, { purpose: 'preview' }])
  expect(reads).toHaveLength(files.length)
  for (const file of files) expect(reads.filter((value) => value === 'GET ' + file.url)).toHaveLength(1)
  await page.screenshot({ path: info.outputPath('personal-media.png'), fullPage: true })
})

test('SH-002 资料架按当前条目和媒体键切换同源预览与下载链接', async ({ page }) => {
  const { mount, detail, reads } = await setupBundleShelf(page)
  await page.goto(origin)
  await mount()
  await page.getByText('浏览资料').click()
  await page.getByRole('button', { name: '合成样片' }).click()
  await expect(page.getByRole('img')).toHaveJSProperty('naturalWidth', 32)
  const select = page.getByRole('combobox')
  await select.selectOption('1')
  await page.locator('audio').evaluate((node: HTMLAudioElement) => node.load())
  await expect
    .poll(() => page.locator('audio').evaluate((node: HTMLAudioElement) => node.duration))
    .toBeCloseTo(0.2)
  await select.selectOption('2')
  await expect(page.locator('video')).toHaveJSProperty('videoWidth', 320)
  const link = page.getByRole('link', { name: '下载媒体' })
  await expect(link).toHaveAttribute('href', new URL(detail).pathname + '/media/preview')
  await expect(link).toHaveAttribute('download', 'preview')
  expect([...reads].sort()).toEqual(['audio', 'cover', 'preview'])
})

test('SH-006/007 草稿引用切换授权后仅在点击时读取当前链接', async ({ page, context }, info) => {
  const { mount, playback, download, previewUrl, transferUrl, calls } = await setupDraftReferences(
    page,
    context,
  )
  await page.goto(origin)
  await mount()
  const link = page.getByRole('link', { name: '打开短时授权' })
  const expected: unknown[] = []
  for (const [button, endpoint, url, content] of [
    ['draft-ref-play', playback, previewUrl, 'preview-v2'],
    ['draft-ref-download', download, transferUrl, 'transfer-v2'],
  ] as const) {
    await page.getByTestId(button).click()
    await expect(link).toHaveAttribute('href', url)
    expected.push(['POST', endpoint, { referenceId: 'ref1' }])
    expect(calls).toEqual(expected)
    const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 5000 }), link.click()])
    await expect(popup.locator('body')).toHaveText(content)
    await popup.close()
    expected.push(['GET', url])
    expect(calls).toEqual(expected)
  }
  await page.getByTestId('draft-references').screenshot({ path: info.outputPath('grants.png') })
})

test('SH-002 只读原件按工作台、素材和版本签发，撤权重开不复用旧地址', async ({ page }, info) => {
  const { mount, files, writes, reads, deny } = await setupOriginalWorkbenches(page)
  await page.goto(origin)
  await mount()
  await expect(page.getByRole('button')).toHaveCount(3)
  expect(writes).toEqual([])
  expect(reads).toEqual([])
  for (const file of files) {
    await page.getByRole('button', { name: file.button }).click()
    await expect(page.locator('[src="' + file.url + '"]')).toBeVisible()
  }
  await expect(page.getByRole('img', { name: 'cover' })).toHaveJSProperty('naturalWidth', 96)
  await expect
    .poll(() => page.locator('audio').evaluate((el: HTMLAudioElement) => el.duration))
    .toBeCloseTo(0.2)
  await expect(page.locator('video')).toHaveJSProperty('videoWidth', 320)
  const expected = files.map((file) => [file.endpoint, { purpose: 'preview' }])
  expect(writes).toEqual(expected)
  expect([...new Set(reads)].sort()).toEqual(files.map((file) => 'GET ' + file.url).sort())
  expect(reads).toHaveLength(files.length)
  await page.screenshot({ path: info.outputPath('originals.png'), fullPage: true })
  await page.getByRole('button', { name: '收起原图' }).click()
  deny()
  await page.getByRole('button', { name: '查看原图' }).click()
  await expect(page.getByRole('alert')).toContainText('无权读取原件')
  await expect(page.locator('img')).toHaveCount(0)
  expect(writes).toEqual([...expected, expected[0]])
  expect(reads).toHaveLength(files.length)
})
