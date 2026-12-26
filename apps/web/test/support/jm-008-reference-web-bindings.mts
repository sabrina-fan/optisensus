import { expect, type Page } from '@playwright/test'
import { syntheticPng } from '../../../api/test/support/jm-006-http-fixtures.mts'
import { expectNotice } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { getReferenceStateApi, recordAt, syntheticReferenceVideo } from './jm-008-reference-web-flow.mts'
import {
  PERSON_CROP,
  PERSON_TRIM,
  PRODUCT_IMAGE_CROP,
  PRODUCT_VIDEO_CROP,
  PRODUCT_VIDEO_TRIM,
  WARDROBE_BAD_CROP,
  WARDROBE_CROP,
  clickAndConfirm,
  fillCrop,
  textOf,
  uploadReference,
} from './jm-008-reference-web-common.mts'

async function verifyPersonBinding(page: Page): Promise<void> {
  await fillCrop(page, 'jm-ref-person', PERSON_CROP)
  await page.getByTestId('jm-ref-person-trim-start').fill(PERSON_TRIM.start)
  await page.getByTestId('jm-ref-person-trim-duration').fill(PERSON_TRIM.duration)
  await uploadReference(page, 'person', {
    name: 'head-motion.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticReferenceVideo({
      width: 720,
      height: 1280,
      seconds: 12,
      color: 'teal',
      audioHz: 440,
    }),
  })
  await expectNotice(page, 'ok', '已绑定人物参考（v4）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  const personStatus = page.getByTestId('jm-ref-person-status')
  await expect(personStatus).toHaveText('已绑定 r1')
  await expect(personStatus).toHaveAttribute('data-status', 'active')
  await expect(personStatus).toHaveAttribute('data-revision', '1')
  const personSummary = page.getByTestId('jm-ref-person-summary')
  await expect(personSummary).toHaveAttribute('data-kind', 'video')
  await expect(personSummary).toContainText('视频 720×1152')
  await expect(personSummary).toContainText('处理版本 head-motion-v2-min-pixels')
  await expect(personSummary).toContainText('裁切 110,224,500×800')
  await expect(personSummary).toContainText('裁短 1s + 4s')
  const personHistory = page.getByTestId('jm-ref-person-history').locator('li')
  await expect(personHistory).toHaveCount(1)
  await expect(personHistory.first()).toHaveAttribute('data-event', 'bound')
  await expect(personHistory.first()).toContainText('已绑定 r1')
  const personLast = page.getByTestId('jm-ref-person-last-result')
  await expect(personLast).toHaveAttribute('data-changed', 'true')
  await expect(personLast).toHaveAttribute('data-replaced', 'false')
  await expect(personLast).toHaveAttribute('data-stale', '')
  await expect(personLast).toHaveAttribute('data-unchanged', '0,1,2')
  await expect(personLast).toContainText('受影响分段：无；未受影响分段：第 1、2、3 段')
}

async function verifyProductImageBinding(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<void> {
  await fillCrop(page, 'jm-ref-product', PRODUCT_IMAGE_CROP)
  await uploadReference(page, 'product', {
    name: 'product-cover.png',
    mimeType: 'image/png',
    buffer: syntheticPng(800, 600, [40, 120, 200]),
  })
  await expectNotice(page, 'ok', '已绑定产品参考（v5）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v5')
  const productStatus = page.getByTestId('jm-ref-product-status')
  await expect(productStatus).toHaveText('已绑定 r1')
  await expect(productStatus).toHaveAttribute('data-revision', '1')
  const productSummary = page.getByTestId('jm-ref-product-summary')
  await expect(productSummary).toHaveAttribute('data-kind', 'image')
  await expect(productSummary).toContainText('图片 200×240')
  await expect(productSummary).toContainText('处理版本 image-crop-v1')
  await expect(productSummary).toContainText('裁切 100,50,200×240')
  await expect(productSummary).toContainText('未裁短')
  const productHistory = page.getByTestId('jm-ref-product-history').locator('li')
  await expect(productHistory).toHaveCount(1)
  await expect(productHistory.first()).toHaveAttribute('data-event', 'bound')
  const productLast = page.getByTestId('jm-ref-product-last-result')
  await expect(productLast).toHaveAttribute('data-stale', '')
  await expect(productLast).toHaveAttribute('data-unchanged', '0,1,2')
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-ref-product-preview'),
    method: 'POST',
    suffix: '/references/product/read-grants',
    status: 200,
  })
  const previewMedia = page.getByTestId('jm-ref-product-preview-media')
  await expect(previewMedia).toBeVisible()
  await expect(previewMedia).toHaveAttribute('data-kind', 'image')
  await expect
    .poll(async () =>
      previewMedia.evaluate((element) => {
        const image = element as HTMLImageElement
        return [image.complete, image.naturalWidth, image.naturalHeight]
      }),
    )
    .toEqual([true, 200, 240])
  const stateAtV5 = await getReferenceStateApi(services, taskId)
  expect(stateAtV5.task_version).toBe(5)
  const refsV5 = recordAt(stateAtV5, 'references')
  expect(textOf(recordAt(refsV5, 'person'), 'status')).toBe('active')
  expect(textOf(recordAt(refsV5, 'product'), 'status')).toBe('active')
  await page.getByTestId('jm-reference-panel').scrollIntoViewIfNeeded()
  await services.screenshot(page, '01-person-product-v5.png')
}

async function verifyProductReplacement(page: Page, services: NarrationWebServices): Promise<void> {
  await fillCrop(page, 'jm-ref-product', PRODUCT_VIDEO_CROP)
  await page.getByTestId('jm-ref-product-trim-start').fill(PRODUCT_VIDEO_TRIM.start)
  await page.getByTestId('jm-ref-product-trim-duration').fill(PRODUCT_VIDEO_TRIM.duration)
  await uploadReference(page, 'product', {
    name: 'product-demo.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticReferenceVideo({
      width: 640,
      height: 480,
      seconds: 6,
      color: 'maroon',
      audioHz: 330,
    }),
  })
  await expectNotice(page, 'ok', '已替换产品参考（v6）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v6')
  const productStatus = page.getByTestId('jm-ref-product-status')
  await expect(productStatus).toHaveText('已绑定 r2')
  await expect(productStatus).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('jm-ref-product-preview-media')).toHaveCount(0)
  const replacedSummary = page.getByTestId('jm-ref-product-summary')
  await expect(replacedSummary).toHaveAttribute('data-kind', 'video')
  await expect(replacedSummary).toContainText('视频 320×320')
  await expect(replacedSummary).toContainText('处理版本 video-crop-v1')
  await expect(replacedSummary).toContainText('裁切 0,0,320×320')
  await expect(replacedSummary).toContainText('裁短 0.5s + 2.5s')
  const productHistory = page.getByTestId('jm-ref-product-history').locator('li')
  await expect(productHistory).toHaveCount(2)
  await expect(productHistory.nth(0)).toHaveAttribute('data-event', 'bound')
  await expect(productHistory.nth(1)).toHaveAttribute('data-event', 'replaced')
  await expect(productHistory.nth(1)).toHaveAttribute('data-stale', '0,1,2')
  await expect(productHistory.nth(1)).toContainText('已替换（原 r1）')
  const productLast = page.getByTestId('jm-ref-product-last-result')
  await expect(productLast).toHaveAttribute('data-changed', 'true')
  await expect(productLast).toHaveAttribute('data-replaced', 'true')
  await expect(productLast).toHaveAttribute('data-stale', '0,1,2')
  await expect(productLast).toHaveAttribute('data-blocked', '')
  await expect(productLast).toHaveAttribute('data-unchanged', '')
  await expect(productLast).toContainText('受影响分段：第 1、2、3 段；未受影响分段：无')
  await services.screenshot(page, '02-product-replaced-v6.png')
}

async function verifyWardrobeBinding(page: Page, services: NarrationWebServices): Promise<void> {
  // Wardrobe reference: too-small crop rejected without bumping version, then fix.
  await fillCrop(page, 'jm-ref-wardrobe', WARDROBE_BAD_CROP)
  const wardrobePng = syntheticPng(400, 400, [200, 90, 60])
  await uploadReference(
    page,
    'wardrobe',
    { name: 'wardrobe.png', mimeType: 'image/png', buffer: wardrobePng },
    422,
  )
  await expectNotice(page, 'error', '服装参考裁切区域至少 96×96 像素')
  await expect(page.getByTestId('jm-ref-wardrobe-error')).toContainText('至少 96×96 像素')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v6')
  await expect(page.getByTestId('jm-ref-wardrobe-status')).toHaveText('未绑定')

  await fillCrop(page, 'jm-ref-wardrobe', WARDROBE_CROP)
  await uploadReference(page, 'wardrobe', {
    name: 'wardrobe.png',
    mimeType: 'image/png',
    buffer: wardrobePng,
  })
  await expectNotice(page, 'ok', '已绑定服装参考（v7）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v7')
  const wardrobeStatus = page.getByTestId('jm-ref-wardrobe-status')
  await expect(wardrobeStatus).toHaveText('已绑定 r1')
  await expect(wardrobeStatus).toHaveAttribute('data-revision', '1')
  const wardrobeSummary = page.getByTestId('jm-ref-wardrobe-summary')
  await expect(wardrobeSummary).toHaveAttribute('data-kind', 'image')
  await expect(wardrobeSummary).toContainText('图片 320×320')
  await expect(wardrobeSummary).toContainText('处理版本 wardrobe-crop-v1')
  await expect(wardrobeSummary).toContainText('裁切 20,20,300×300')
  const wardrobeHistory = page.getByTestId('jm-ref-wardrobe-history').locator('li')
  await expect(wardrobeHistory).toHaveCount(1)
  await expect(wardrobeHistory.first()).toHaveAttribute('data-event', 'bound')
  const wardrobeLast = page.getByTestId('jm-ref-wardrobe-last-result')
  await expect(wardrobeLast).toHaveAttribute('data-changed', 'true')
  await expect(wardrobeLast).toHaveAttribute('data-stale', '')
  await expect(wardrobeLast).toHaveAttribute('data-unchanged', '0,1,2')
  await expect(wardrobeLast).toContainText('受影响分段：无；未受影响分段：第 1、2、3 段')
  await services.screenshot(page, '03-wardrobe-bound-v7.png')
}

export async function verifyReferenceBindings(
  page: Page,
  input: { services: NarrationWebServices; taskId: string },
): Promise<void> {
  await verifyPersonBinding(page)
  await verifyProductImageBinding(page, input.services, input.taskId)
  await verifyProductReplacement(page, input.services)
  await verifyWardrobeBinding(page, input.services)
}
