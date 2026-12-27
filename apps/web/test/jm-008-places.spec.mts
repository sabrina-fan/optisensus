import { permissionApiRequest } from './support/permissions-web-api.mts'
import { createJm004Task } from './support/jm-004-transcription-web-flow.mts'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { syntheticPng } from '../../api/test/support/jm-006-http-fixtures.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  clickAndConfirm,
  createTourWithOutfits,
  openNarration,
  uploadReference,
  type UploadFile,
} from './support/jm-008-reference-web-common.mts'
import {
  getReferenceStateApi,
  recordAt,
  syntheticReferenceVideo,
} from './support/jm-008-reference-web-flow.mts'

async function uploadLocation(page: Page, file: UploadFile) {
  await page.getByTestId('jm-ref-location-input').setInputFiles(file)
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-ref-location-upload'),
    method: 'POST',
    suffix: '/references/location/uploads',
    status: 201,
  })
}

async function bindAndReplace(page: Page, services: NarrationWebServices) {
  const card = page.getByTestId('jm-ref-location-card')
  const status = page.getByTestId('jm-ref-location-status')
  await expect(card.getByRole('heading', { name: '场地参考' })).toBeVisible()
  await uploadReference(page, 'product', {
    name: 'product.png',
    mimeType: 'image/png',
    buffer: syntheticPng(400, 400, [240, 140, 40]),
  })
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r1')
  await uploadLocation(page, {
    name: 'hall.png',
    mimeType: 'image/png',
    buffer: syntheticPng(640, 360, [50, 130, 125]),
  })
  await expect(status).toHaveText('已绑定 r1')
  await page.getByTestId('jm-ref-location-preview').click()
  await expect(page.getByTestId('jm-ref-location-preview-media')).toBeVisible()
  await card.screenshot({ path: resolve(services.screenshotDir, 'image.png') })
  await uploadLocation(page, {
    name: 'room.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticReferenceVideo({ width: 640, height: 360, seconds: 3, color: 'blue' }),
  })
  await expect(status).toHaveText('已绑定 r2')
  await expect(page.getByTestId('jm-reference-reconfirm-status')).toHaveAttribute('data-stale', '0,1,2')
  await card.screenshot({ path: resolve(services.screenshotDir, 'video.png') })
  await page.getByTestId('jm-reference-reconfirm-button').click()
  await expect(page.getByTestId('jm-reference-reconfirm-status')).toHaveAttribute('data-stale', '')
}

async function copyAndRemove(
  page: Page,
  services: NarrationWebServices,
  id: string,
  source: Record<string, unknown>,
) {
  await page.getByTestId('jm-appearance-copy-name').fill('场地复用')
  await page.getByTestId('jm-appearance-copy-mode-2').selectOption('custom')
  await page.getByTestId('jm-appearance-copy-custom-2').fill('蓝色外套')
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-appearance-copy-submit'),
    method: 'POST',
    suffix: '/copy-appearance',
    status: 201,
  })
  const copy = page.getByTestId('jm-appearance-copy-item')
  await expect(copy).toContainText('场地')
  const target = await copy.getAttribute('data-target-task-id')
  if (!target) throw new Error('缺少副本任务 ID')
  const readCopy = async () => recordAt(await getReferenceStateApi(services, target), 'references')
  expect(recordAt(await readCopy(), 'location').processed).toEqual(recordAt(source, 'location').processed)
  expect(recordAt(await readCopy(), 'scene_image').processed).toEqual(
    recordAt(source, 'scene_image').processed,
  )
  await page.getByTestId('jm-ref-scene_image-remove').click()
  await expect(page.getByTestId('jm-ref-scene_image-status')).toHaveText('已移除')
  await expect(page.getByTestId('jm-ref-location-status')).toHaveText('已绑定 r1')
  await page.getByTestId('jm-ref-location-remove').click()
  await expect(page.getByTestId('jm-ref-location-status')).toHaveText('已移除')
  expect((await readCopy()).product).toMatchObject({ status: 'active' })
  expect(recordAt(await getReferenceStateApi(services, id), 'references')).toEqual(source)
  return { target, readCopy }
}

test('带看独立场地图片与视频、重新确认、复制换装及移除', async ({ page }) => {
  const services = await startNarrationWebServices({
    screenshotDir: '.cache/places32',
    label: 'JM-008 场地',
    batch: 'jmplaces',
    media: true,
  })
  try {
    const { blocked } = await openNarration(page, services)
    const post = (task: string, action: string, body: unknown, cookie = services.ownerCookie) =>
      permissionApiRequest(
        services.apiBase,
        `/v1/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks/${task}/references/location_reference/${action}`,
        { method: 'POST', cookie, body },
      )
    const narration = await createJm004Task(page)
    await expect(page.getByTestId('jm-ref-product-card')).toBeVisible()
    await expect(page.getByTestId('jm-ref-scene_image-card')).toBeVisible()
    await expect(page.getByTestId('jm-ref-location-card')).toHaveCount(0)
    const upload = { fileName: 'hall.png', contentType: 'image/png', byteSize: 1024 }
    expect((await post(narration, 'uploads', upload)).status).toBe(400)
    const id = await createTourWithOutfits(page)
    expect((await post(id, 'uploads', upload, services.viewerCookie)).status).toBe(403)
    await bindAndReplace(page, services)
    const card = page.getByTestId('jm-ref-scene_image-card')
    await expect(card).toContainText('不会发送给生成模型')
    await uploadReference(page, 'scene_image', {
      name: 'style.png',
      mimeType: 'image/png',
      buffer: syntheticPng(400, 400, [80, 140, 180]),
    })
    await expect(page.getByTestId('jm-ref-scene_image-status')).toHaveText('已绑定 r1')
    await page.getByTestId('jm-ref-scene_image-preview').click()
    await expect(page.getByTestId('jm-ref-scene_image-preview-media')).toBeVisible()
    await card.screenshot({ path: resolve(services.screenshotDir, 'scene-image.png') })
    await expect(page.getByTestId('jm-reference-reconfirm-status')).toHaveAttribute('data-stale', '')
    expect((await post(id, 'remove', { expectedVersion: 1 })).status).toBe(409)
    const source = recordAt(await getReferenceStateApi(services, id), 'references')
    expect(source.location).toMatchObject({ role: 'location', revision: 2, processed: { kind: 'video' } })
    expect(source.product).toMatchObject({ role: 'product', revision: 1, processed: { kind: 'image' } })
    expect(source.wardrobe).toBeNull()
    const { target, readCopy } = await copyAndRemove(page, services, id, source)
    const version = recordAt(recordAt(source, 'location'), 'processed').platform_version_id
    const removed = await getReferenceStateApi(services, target)
    const attached = await post(target, 'attach', {
      expectedVersion: removed.task_version,
      platformVersionId: version,
      crop: null,
      trim: null,
    })
    expect(attached.status).toBe(200)
    expect((await readCopy()).location).toMatchObject({ role: 'location', status: 'active', revision: 2 })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
