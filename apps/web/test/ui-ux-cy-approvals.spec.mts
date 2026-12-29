import { execFileSync } from 'node:child_process'
import { ffmpegPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { uploadCyAsset } from './support/editor-web-infra.mts'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditApprovalWebServices } from './support/cy-006-edit-approval-web-services.mts'
import { startReferenceWebServices } from './support/cy-005-reference-web-services.mts'

test.setTimeout(120000)
test.use({ trace: 'off', actionTimeout: 8000 })

type Studio = {
  cookie: string
  webBase: string
  workspaceId: string
  projectId: string
  platform: { url: string }
}
async function openProject(page: Page, s: Studio, tool: string) {
  const blocked: string[] = []
  await blockExternal(page, new URL(s.webBase).origin, blocked, [new URL(s.platform.url).origin])
  const cookie = s.cookie.split(';')[0]!
  const i = cookie.indexOf('=')
  await page.context().addCookies([{ name: cookie.slice(0, i), value: cookie.slice(i + 1), url: s.webBase }])
  const url =
    s.webBase + '/workbench/cy/projects/' + s.projectId + '/' + tool + '?workspaceId=' + s.workspaceId
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  return { url, blocked }
}
async function playFrame(video: Locator) {
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true
    await v.play()
  })
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.5)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
}
async function matrix(page: Page, name: string) {
  const themes = [
    { colorScheme: 'light', reducedMotion: 'no-preference' },
    { colorScheme: 'dark', reducedMotion: 'reduce' },
  ] as const
  for (const { colorScheme, reducedMotion } of themes) {
    await page.emulateMedia({
      colorScheme,
      reducedMotion,
    })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      if (name === 'layouts' && width >= 820)
        await expect
          .soft(page.getByTestId('edit-select-layout').last())
          .toBeInViewport({ ratio: 1, timeout: 1000 })
      await page.screenshot({
        path: '../../.cache/ux-cy-approvals/' + name + '-' + colorScheme + '-' + width + '.png',
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
}
async function navigation(page: Page, player?: Locator) {
  const position = () => player?.evaluate((el: HTMLVideoElement) => [el.currentTime, el.paused])
  const before = await position()
  const trigger = page.getByRole('button', { name: /项目导航/u })
  await trigger.press('Enter')
  const menu = page.getByRole('navigation', { name: '项目导航' })
  await expect(menu).toBeVisible()
  const active = menu.locator('[aria-current=page]')
  await expect(active).toHaveCount(1)
  const revisions = page.getByTestId('edit-open-revisions-link')
  if (await revisions.count()) {
    await expect
      .soft(menu.getByRole('link', { name: '版本改片' }))
      .toHaveAttribute('href', (await revisions.getAttribute('href'))!, { timeout: 700 })
  }
  await expect.soft(active).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(trigger).toBeFocused()
  expect(await position()).toEqual(before)
}
test('CY-006 普通与工作室首屏可以直接选版并回到项目导航', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  try {
    const { url, blocked } = await openProject(page, s, 'edit-approvals')
    const create = page.getByTestId('edit-create-button')
    await expect(create).toBeEnabled()
    const thumbnail = page.getByTestId('edit-create-panel').getByRole('img', { name: /样片素材/u })
    await expect(thumbnail).toBeInViewport({ ratio: 1 })
    await matrix(page, 'create')
    await expect.soft(create).toBeInViewport({ ratio: 1, timeout: 1000 })
    await page.goto(url + '&studio=1')
    await expect(create).toBeEnabled()
    await expect.soft(create).toBeInViewport({ ratio: 1, timeout: 1000 })
    await page.getByTestId('edit-options-snapshot-select').selectOption(s.snapshotId)
    await create.click()
    const layouts = page.getByTestId('edit-layout-preview')
    await expect(layouts).toHaveCount(3)
    await inspectFlows(page)
    await matrix(page, 'layouts')
    await expect.soft(layouts.first()).toBeInViewport({ ratio: 1, timeout: 1000 })
    await expect
      .soft(page.getByTestId('edit-select-layout').first())
      .toBeInViewport({ ratio: 1, timeout: 1000 })
    await navigation(page)
    await page.route('**/read-grants', (route) =>
      route.fulfill({ status: 403, json: { error: 'FORBIDDEN' } }),
    )
    await page.goto(url)
    const choose = page.getByTestId('edit-select-layout').last()
    await expect(choose).toBeDisabled()
    await expect(layouts).toHaveCount(0)
    await expect(page.getByRole('button', { name: '重新加载' })).toBeVisible()
    await page.unroute('**/read-grants')
    await page.getByRole('button', { name: '重新加载' }).click()
    await expect(choose).toBeEnabled()
    await choose.click()
    const sample = page.getByTestId('edit-sample-video')
    await expect(sample).toBeVisible({ timeout: 40000 })
    await expect.soft(sample).toBeInViewport({ ratio: 1, timeout: 1500 })
    await expect.poll(() => sample.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0)
    await expect.poll(() => sample.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2)
    await playFrame(sample)
    await navigation(page, sample)
    await matrix(page, 'sample')
    await expect
      .soft(page.getByTestId('edit-approve-sample-button'))
      .toBeInViewport({ ratio: 1, timeout: 1000 })
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
test('CY-005 参考片首屏可选视频，项目导航支持键盘', async ({ page }) => {
  const s = await startReferenceWebServices()
  try {
    const clip = await studioClip(s)
    const posts: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST') posts.push(new URL(r.url()).pathname)
    })
    const { blocked } = await openProject(page, s, 'reference-proposals')
    const video = page.getByTestId('reference-vision').getByLabel('参考视频')
    await expect(video).toBeVisible()
    const preview = page.getByTestId('reference-vision').locator('video')
    await video.selectOption(clip.assetId + ':' + clip.versionId)
    await expect.poll(() => preview.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(640)
    await expect.poll(() => preview.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2)
    await playFrame(preview)
    await verifyResearchLayout(page, preview)
    await expect.soft(video).toBeInViewport({ ratio: 1, timeout: 1000 })
    await navigation(page, preview)
    await expect(video).toHaveValue(clip.assetId + ':' + clip.versionId)
    const key = s.videoB.assetId + ':' + s.videoB.versionId
    await page.route(
      '**/versions/' + s.videoB.versionId + '/read-grants',
      (route) => route.fulfill({ status: 403, json: { error: 'FORBIDDEN' } }),
      { times: 1 },
    )
    await video.selectOption(key)
    await expect(preview).toHaveCount(0)
    const retry = page.getByRole('button', { name: '重试预览' })
    await expect(retry).toBeVisible()
    await retry.click()
    await expect(retry).toBeVisible()
    await video.selectOption(clip.assetId + ':' + clip.versionId)
    await expect.poll(() => preview.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(640)
    await expect(page.getByTestId('reference-vision').getByRole('checkbox')).not.toBeChecked()
    expect(posts.filter((p) => !p.endsWith('/read-grants'))).toEqual([])
    expect(s.frameSubmissions()).toBe(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function studioClip(s: Awaited<ReturnType<typeof startReferenceWebServices>>) {
  const bytes = execFileSync(
    ffmpegPathForTests(),
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=12',
      '-t',
      '2',
      '-c:v',
      'libvpx-vp9',
      '-f',
      'webm',
      'pipe:1',
    ],
    { timeout: 15000 },
  )
  return uploadCyAsset(s.apiBase, s.cookie, s.workspaceId, s.projectId, {
    bytes,
    name: '光影练习',
    fileName: 'studio.webm',
    contentType: 'video/webm',
    category: 'video',
    purpose: 'source',
  })
}

async function inspectFlows(page: Page) {
  const review = page.getByRole('region', { name: '审批画面与确认' })
  await expect(review.getByTestId('edit-layout-preview')).toHaveCount(3)
  const flows = page.getByRole('button', { name: '审批流程', exact: true })
  const list = page.getByTestId('edit-flow-list')
  await expect(list).toBeVisible()
  const selected = list.getByRole('button', { pressed: true })
  const id = await selected.getAttribute('data-edit-id')
  const calls: string[] = []
  page.on('request', record)
  function record(r: import('@playwright/test').Request) {
    if (['xhr', 'fetch'].includes(r.resourceType())) calls.push(r.method() + ' ' + r.url())
  }
  await flows.press('Enter')
  await expect(list).toBeHidden()
  await review.getByRole('link', { name: '切换流程' }).press('Enter')
  await expect(list).toBeFocused()
  const remove = list.getByRole('button', { name: '移除任务' })
  await remove.press('Enter')
  await page.keyboard.press('Escape')
  await expect(remove).toBeFocused()
  await expect(list).toBeVisible()
  await selected.press('Escape')
  await expect(flows).toBeFocused()
  await expect(list).toBeHidden()
  await flows.press('Space')
  await expect(selected).toHaveAttribute('data-edit-id', id!)
  await page.setViewportSize({ width: 1440, height: 960 })
  await expect(list).toBeVisible()
  await expect(flows).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(selected).toHaveAttribute('data-edit-id', id!)
  page.off('request', record)
  expect(calls).toEqual([])
}

async function verifyResearchLayout(page: Page, preview: Locator) {
  const research = page.getByRole('region', { name: '双片研究设置' })
  const player = page.getByRole('region', { name: '播放器', exact: true })
  await expect(player.locator('video')).toBeVisible()
  const script = research.getByLabel('口播文案（选填）')
  const text = '第一次试拍｜保留手写草稿与选区'
  await script.fill(text)
  await script.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 10))
  const frame = await preview.elementHandle()
  const pausedAt = await preview.evaluate((v: HTMLVideoElement) => v.currentTime)
  const requests: string[] = []
  function watch(r: import('@playwright/test').Request) {
    if (['xhr', 'fetch'].includes(r.resourceType())) requests.push(r.url())
  }
  page.on('request', watch)
  await matrix(page, 'research')
  page.off('request', watch)
  expect(requests).toEqual([])
  await expect(script).toHaveValue(text)
  expect(await script.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    4, 10,
  ])
  await expect(research.getByRole('checkbox')).not.toBeChecked()
  expect(await preview.evaluate((v, old) => v === old, frame)).toBe(true)
  expect(await preview.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(pausedAt)
}
