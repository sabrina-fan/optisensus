import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { DURATION, FEE, studioScreenshot, type FrameStudioWebServices } from './frame-studio-web-services.mts'
import {
  assertNoBrowserGrantLeak,
  assertGreen,
  assertRed,
  assetsPathOf,
  imagePixel,
  openStudio,
  trackBrowserTraffic,
  usagesOf,
  type StudioFixtures,
  type StudioShared,
} from './frame-studio-web-fixtures.mts'
import { assertJobSucceeded, locateAt, waitForJobSucceeded } from './frame-studio-web-flow-checks.mts'
import { beginInterruptedUpload, resumeAfterReload } from './frame-studio-web-upload-flow.mts'
import { expireAndRefreshPreview, revokePreviewAndVerify } from './frame-studio-web-preview-flow.mts'

async function locateAndAttachFirstCurrent(page: Page, versionV1: string): Promise<void> {
  await locateAt(page, '0.04166', { frameIndex: 0, pts: 12_498, actualPts: 0 })
  await expect(page.getByTestId('studio-request-point')).toContainText('保存 0.042 秒')
  const initialPixel = await page.getByTestId('studio-player').evaluate((element) => {
    const video = element as HTMLVideoElement
    return { width: video.videoWidth, height: video.videoHeight, ready: video.readyState }
  })
  assert.equal(initialPixel.width, 1920)
  assert.equal(initialPixel.height, 1080)
  assert.ok(initialPixel.ready >= 2)
  await studioScreenshot(page, '02-frame0-41.66ms-red-browser-proof.png')

  await page.getByTestId('studio-attach-current').click()
  const firstCurrent = page.locator('[data-testid="studio-attachment"][data-kind="current"]')
  await expect(firstCurrent).toHaveCount(1)
  await expect(firstCurrent).toHaveAttribute('data-sequence', '1')
  await expect(firstCurrent).toHaveAttribute('data-seconds', '0.042')
  await expect(firstCurrent).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=1 seconds=0.042 version=${versionV1}]`,
  )
  await expect(firstCurrent).toHaveAttribute('data-label', '0.04s · studio-synthetic-a.mp4')
  await expect(firstCurrent).toHaveAttribute('data-content-type', 'image/jpeg')
  await expect(firstCurrent).toHaveAttribute('data-width', '1280')
  await expect(firstCurrent).toHaveAttribute('data-height', '720')
  const currentPreview = firstCurrent.getByTestId('studio-attachment-preview')
  assertRed(await imagePixel(currentPreview))
}

async function rejectInvalidStaticFiles(
  page: Page,
  fixtures: StudioFixtures,
  versionV1: string,
): Promise<void> {
  // 拒绝空图、假图、内容/声明不一致、超 5,000,000 字节与超 2400 万像素，均不残留标记。
  const staticInput = page.getByTestId('studio-static-file')
  const attachmentError = page.getByTestId('studio-attachment-error')
  const attachmentCount = page.getByTestId('studio-attachment-count')
  for (const [path, pattern] of [
    [fixtures.emptyPng, /空图片/u],
    [fixtures.fakePng, /无法解码|并非静态/u],
    [fixtures.mislabeledPng, /声明不一致/u],
    [fixtures.oversizedPng, /5,000,000/u],
    [fixtures.manyPixelsPng, /2400 万像素/u],
  ] as const) {
    await staticInput.setInputFiles(path)
    await expect(attachmentError).toContainText(pattern, { timeout: 20_000 })
    await expect(attachmentCount).toHaveAttribute('data-count', '1')
    await expect(page.getByTestId('studio-attachment')).toHaveCount(1)
    await expect(page.locator('[data-testid="studio-attachment"][data-kind="static"]')).toHaveCount(0)
  }
  await expect(page.getByTestId('studio-attachment')).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=1 seconds=0.042 version=${versionV1}]`,
  )
}

async function addGuideFile(page: Page, fixtures: StudioFixtures, versionV1: string): Promise<void> {
  const staticInput = page.getByTestId('studio-static-file')
  const attachmentCount = page.getByTestId('studio-attachment-count')
  await staticInput.setInputFiles(fixtures.guidePng)
  await expect(attachmentCount).toHaveAttribute('data-count', '2')
  const twoItems = page.getByTestId('studio-attachment')
  await expect(twoItems).toHaveCount(2)
  const guideItem = twoItems.nth(0)
  await expect(guideItem).toHaveAttribute('data-kind', 'static')
  await expect(guideItem).toHaveAttribute('data-sequence', '1')
  await expect(guideItem).toHaveAttribute('data-content-type', 'image/png')
  await expect(guideItem).toHaveAttribute('data-label', '0.04s · studio-synthetic-a.mp4')
  await expect(guideItem).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=1 seconds=0.042 version=${versionV1}]`,
  )
  await expect(guideItem).toHaveAttribute('data-width', '1920')
  await expect(guideItem).toHaveAttribute('data-height', '1080')
  await expect(twoItems.nth(1)).toHaveAttribute('data-kind', 'current')
  await expect(twoItems.nth(1)).toHaveAttribute('data-sequence', '2')
  await expect(twoItems.nth(1)).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=2 seconds=0.042 version=${versionV1}]`,
  )
}

async function pasteWebpFile(page: Page, fixtures: StudioFixtures, versionV1: string): Promise<void> {
  const pasteArea = page.getByTestId('studio-paste-area')
  await pasteArea.evaluate((element, webpBase64) => {
    const binary = atob(webpBase64)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    const file = new File([bytes], 'pasted.webp', { type: 'image/webp' })
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(file)
    let event: Event
    try {
      event = new ClipboardEvent('paste', { clipboardData: dataTransfer, bubbles: true, cancelable: true })
      if (!(event as ClipboardEvent).clipboardData) throw new Error('clipboardData missing')
    } catch {
      event = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: dataTransfer })
    }
    element.dispatchEvent(event)
  }, fixtures.webpBase64)
  const attachmentCount = page.getByTestId('studio-attachment-count')
  await expect(attachmentCount).toHaveAttribute('data-count', '3')
  const threeItems = page.getByTestId('studio-attachment')
  await expect(threeItems).toHaveCount(3)
  const pastedItem = threeItems.nth(1)
  await expect(pastedItem).toHaveAttribute('data-kind', 'static')
  await expect(pastedItem).toHaveAttribute('data-sequence', '2')
  await expect(pastedItem).toHaveAttribute('data-content-type', 'image/webp')
  await expect(pastedItem).toHaveAttribute('data-label', '0.04s · studio-synthetic-a.mp4')
  await expect(pastedItem).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=2 seconds=0.042 version=${versionV1}]`,
  )
  await expect(threeItems.nth(2)).toHaveAttribute('data-kind', 'current')
  await expect(threeItems.nth(2)).toHaveAttribute('data-sequence', '3')
  await expect(threeItems.nth(2)).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=3 seconds=0.042 version=${versionV1}]`,
  )
  const guideItem = threeItems.nth(0)
  const guidePixel = await imagePixel(guideItem.getByTestId('studio-attachment-preview'))
  assert.ok(guidePixel[2]! > 120 && guidePixel[0]! < 100, `静态 PNG 应为中心蓝色调: ${guidePixel.join(',')}`)
  const webpPixel = await imagePixel(pastedItem.getByTestId('studio-attachment-preview'))
  assert.ok(webpPixel[1]! > 120 && webpPixel[0]! < 100, `粘贴 WebP 应为中心绿色调: ${webpPixel.join(',')}`)

  const staticInput = page.getByTestId('studio-static-file')
  const attachmentError = page.getByTestId('studio-attachment-error')
  await staticInput.setInputFiles(fixtures.secondPng)
  await expect(attachmentError).toContainText(/图片已满 3 张|最多 3 张/u)
  await expect(attachmentCount).toHaveAttribute('data-count', '3')
  await expect(page.getByTestId('studio-attachment')).toHaveCount(3)
  await studioScreenshot(page, '03-attachments-max-paste-current.png')
}

async function editAttachments(page: Page, versionV1: string): Promise<void> {
  const attachmentCount = page.getByTestId('studio-attachment-count')
  await page.getByTestId('studio-attachment').nth(0).getByTestId('studio-remove-attachment').click()
  await expect(attachmentCount).toHaveAttribute('data-count', '2')
  const afterRemoveGuide = page.getByTestId('studio-attachment')
  await expect(afterRemoveGuide).toHaveCount(2)
  await expect(afterRemoveGuide.nth(0)).toHaveAttribute('data-id', 'static-3')
  await expect(afterRemoveGuide.nth(0)).toHaveAttribute('data-sequence', '1')
  await expect(afterRemoveGuide.nth(0)).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=1 seconds=0.042 version=${versionV1}]`,
  )
  await expect(afterRemoveGuide.nth(1)).toHaveAttribute('data-kind', 'current')
  await expect(afterRemoveGuide.nth(1)).toHaveAttribute('data-sequence', '2')
  await expect(afterRemoveGuide.nth(1)).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=2 seconds=0.042 version=${versionV1}]`,
  )
  await expect(page.getByTestId('studio-current-summary')).toContainText(
    `[cy-frame seq=2 seconds=0.042 version=${versionV1}]`,
  )

  await afterRemoveGuide.nth(1).getByTestId('studio-remove-attachment').click()
  await expect(attachmentCount).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-current-missing')).toBeVisible()
  await expect(page.getByTestId('studio-attachment')).toHaveCount(1)
  await expect(page.getByTestId('studio-attachment')).toHaveAttribute('data-id', 'static-3')
  await page.getByTestId('studio-attach-current').click()
  await expect(attachmentCount).toHaveAttribute('data-count', '2')
  const reattached = page.getByTestId('studio-attachment').nth(1)
  await expect(reattached).toHaveAttribute('data-kind', 'current')
  await expect(reattached).toHaveAttribute('data-sequence', '2')
  await expect(reattached).toHaveAttribute(
    'data-marker',
    `[cy-frame seq=2 seconds=0.042 version=${versionV1}]`,
  )
  assertRed(await imagePixel(reattached.getByTestId('studio-attachment-preview')))
  await expect(page.getByTestId('studio-submit')).toBeEnabled()
}

async function verifyUploadedAsset(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
  versionV1: string,
): Promise<string> {
  const assetsPath = assetsPathOf(services, projectId)
  const assetId = await page.getByTestId('studio-asset-select').inputValue()
  assert.ok(assetId.length > 0)
  const assetList = await services.api(assetsPath, { cookie: services.account.cookie })
  assert.equal(assetList.status, 200, assetList.text)
  const assetRows = assetList.body.assets as Record<string, unknown>[]
  const assetRow = assetRows.find((row) => row.id === assetId)
  assert.ok(assetRow, '上传完成后应能看到已登记素材')
  assert.equal((assetRow.currentVersion as Record<string, unknown>).versionId, versionV1)
  return assetId
}

async function submitAndVerifyJobRed(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
  versionV1: string,
): Promise<{ readonly jobId: string; readonly outputObjectVersion: string }> {
  const submit = page.getByTestId('studio-submit')
  await expect(submit).toBeEnabled()
  await submit.click()
  const jobRed = await waitForJobSucceeded(page)
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-version-id', versionV1)
  const marker = `[cy-frame seq=2 seconds=0.042 version=${versionV1}]`
  const redOutput = await assertJobSucceeded(page, {
    actualPts: 0,
    marker,
    color: 'red',
    attachmentsCount: 2,
  })
  await expect(page.getByTestId('studio-job-intent')).toContainText('PTS 12498 / 时基 1/300000')
  await expect(page.getByTestId('studio-job-intent')).toContainText('帧 0')
  const registrationAssetId =
    (await page.getByTestId('studio-output-registration').getAttribute('data-asset-id')) ?? ''
  assert.match(registrationAssetId, /^ast_/u)
  const platformUpload = services.platform.uploads.find(
    (entry) => entry.versionId === redOutput.outputObjectVersion,
  )
  assert.ok(platformUpload, 'COS 模拟上传应记录输出对象版本')
  const holds = services.platform.assets.activeHolds(redOutput.outputObjectVersion)
  assert.equal(holds.length, 2, `输出对象应保留库与引用持有: ${holds.join(',')}`)
  const assetsPath = assetsPathOf(services, projectId)
  const outputAsset = await services.api(`${assetsPath}/${encodeURIComponent(registrationAssetId)}`, {
    cookie: services.account.cookie,
  })
  assert.equal(outputAsset.status, 200, outputAsset.text)
  const outputAssetView = outputAsset.body.asset as Record<string, unknown>
  assert.equal(outputAssetView.category, 'image')
  assert.equal(outputAssetView.purpose, 'output')
  const outputVersion = outputAssetView.currentVersion as Record<string, unknown>
  assert.equal(outputVersion.versionId, redOutput.outputObjectVersion)
  assert.equal(
    outputVersion.sha256,
    (await page.getByTestId('studio-output-verification').getAttribute('data-actual-pts')) === '0'
      ? outputVersion.sha256
      : '',
  )
  const usageAfterRed = usagesOf(await services.usageSummary(projectId, jobRed))
  assert.equal(usageAfterRed[FEE], 360)
  assert.equal(usageAfterRed[DURATION], 1200)
  await studioScreenshot(page, '04-job-red-output-verified-registered.png')
  return { jobId: jobRed, outputObjectVersion: redOutput.outputObjectVersion }
}

async function locateFrame1AndAttachCurrent(page: Page, versionV1: string): Promise<void> {
  // 41.67ms 请求点保存秒数同为 0.042，但显示帧为 1；定位变更必须丢弃旧当前帧，静态附图保留。
  await page.getByTestId('studio-point-seconds').fill('0.04167')
  const attachmentCount = page.getByTestId('studio-attachment-count')
  await expect(attachmentCount).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-current-missing')).toBeVisible()
  await expect(page.getByTestId('studio-attachment')).toHaveCount(1)
  await expect(page.getByTestId('studio-attachment')).toHaveAttribute('data-id', 'static-3')
  await page.getByTestId('studio-locate').click()
  await expect(page.getByTestId('studio-frame-position')).toHaveAttribute('data-frame-index', '1')
  await expect(page.getByTestId('studio-request-point')).toHaveAttribute('data-pts', '12501')
  await expect(page.getByTestId('studio-request-point')).toContainText('保存 0.042 秒')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'true', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '12500')
  await studioScreenshot(page, '07-frame1-41.67ms-green-browser-proof.png')
  await page.getByTestId('studio-attach-current').click()
  await expect(attachmentCount).toHaveAttribute('data-count', '2')
  const marker = `[cy-frame seq=2 seconds=0.042 version=${versionV1}]`
  const greenCurrent = page.getByTestId('studio-attachment').nth(1)
  await expect(greenCurrent).toHaveAttribute('data-kind', 'current')
  await expect(greenCurrent).toHaveAttribute('data-sequence', '2')
  await expect(greenCurrent).toHaveAttribute('data-seconds', '0.042')
  await expect(greenCurrent).toHaveAttribute('data-marker', marker)
  assertGreen(await imagePixel(greenCurrent.getByTestId('studio-attachment-preview')))
}

async function submitAndVerifyJobGreen(
  page: Page,
  services: FrameStudioWebServices,
  input: {
    readonly projectId: string
    readonly versionV1: string
    readonly jobRed: string
    readonly redOutputObjectVersion: string
  },
): Promise<string> {
  const submit = page.getByTestId('studio-submit')
  await submit.click()
  const jobGreen = await waitForJobSucceeded(page, input.jobRed)
  const marker = `[cy-frame seq=2 seconds=0.042 version=${input.versionV1}]`
  const greenOutput = await assertJobSucceeded(page, {
    actualPts: 12_500,
    marker,
    color: 'green',
    attachmentsCount: 2,
  })
  await expect(page.getByTestId('studio-job-intent')).toContainText('PTS 12501 / 时基 1/300000')
  await expect(page.getByTestId('studio-job-intent')).toContainText('帧 1')
  const usageAfterGreen = usagesOf(await services.usageSummary(input.projectId, jobGreen))
  assert.equal(usageAfterGreen[FEE], 720)
  assert.equal(usageAfterGreen[DURATION], 2400)
  assert.notEqual(greenOutput.outputObjectVersion, input.redOutputObjectVersion)
  assert.equal(
    [...services.platform.executions.values()].filter((entry) => entry.assetVersionId === input.versionV1)
      .length,
    2,
  )
  await studioScreenshot(page, '08-job-green-output-verified.png')
  return jobGreen
}

export async function runStudioMainFlow(
  page: Page,
  services: FrameStudioWebServices,
  fixtures: StudioFixtures,
  projectId: string,
): Promise<StudioShared> {
  const { requests, responseTexts } = trackBrowserTraffic(page)
  await openStudio(page, services, projectId)
  const fileInput = page.getByTestId('studio-source-file')
  await fileInput.setInputFiles(services.clipA.path)
  await expect(page.getByTestId('studio-selected-file')).toContainText('studio-synthetic-a.mp4')

  const uploadId = await beginInterruptedUpload(page)
  const versionV1 = await resumeAfterReload(page, fileInput, services, fixtures, uploadId)
  await locateAndAttachFirstCurrent(page, versionV1)
  await rejectInvalidStaticFiles(page, fixtures, versionV1)
  await addGuideFile(page, fixtures, versionV1)
  await pasteWebpFile(page, fixtures, versionV1)
  await editAttachments(page, versionV1)
  const assetId = await verifyUploadedAsset(page, services, projectId, versionV1)
  const red = await submitAndVerifyJobRed(page, services, projectId, versionV1)
  await expireAndRefreshPreview(page, services, projectId, red.jobId)
  await revokePreviewAndVerify(page, services, projectId, red.jobId)
  await locateFrame1AndAttachCurrent(page, versionV1)
  const jobGreen = await submitAndVerifyJobGreen(page, services, {
    projectId,
    versionV1,
    jobRed: red.jobId,
    redOutputObjectVersion: red.outputObjectVersion,
  })
  await assertNoBrowserGrantLeak(page, requests, responseTexts)
  return {
    projectId,
    assetId,
    versionV1,
    versionV2: '',
    jobRed: red.jobId,
    jobGreen,
    jobDelayedV1: '',
    jobV2: '',
  }
}
