import { expect, test, type Page } from '@playwright/test'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import {
  TOUR_SCRIPT,
  freezeSegmentViaApi,
  getTourHistoryApi,
  reloadAndOpenTourTask,
} from './support/jm-007-tour-web-flow.mts'
import { clickTaskItem, openNarration, SOURCE_TASK_NAME } from './support/jm-008-reference-web-common.mts'
import { verifyReferenceBindings } from './support/jm-008-reference-web-bindings.mts'
import { verifyCopyFlow } from './support/jm-008-reference-web-copy.mts'
import { verifyWardrobeFlow } from './support/jm-008-reference-web-wardrobe.mts'
import { getReferenceStateApi } from './support/jm-008-reference-web-flow.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

async function planTour(page: Page) {
  const field = (key: string) => page.getByTestId(key)
  await field('narration-task-new').click()
  await field('narration-task-kind').selectOption('tour')
  await expect(field('narration-task-scene')).toBeHidden()
  await field('tour-style').selectOption('urban')
  await field('tour-shot-pacing').selectOption('continuous')
  await field('narration-task-name').fill(SOURCE_TASK_NAME)
  await field('narration-task-script').fill(TOUR_SCRIPT)
  await field('narration-task-speed').fill('2')
  await field('narration-task-budget').fill('300')
  await clickAndAwait(page, field('narration-task-save'), 'POST', '/jm/tasks', 201)
  const id = await field('narration-task-item').first().getAttribute('data-task-id')
  if (!id) throw new Error('无任务编号')
  await clickAndAwait(page, field('narration-plan'), 'POST', '/plan', 200)
  await expect(field('tour-segment-card-2')).toBeVisible()
  return id
}

test('JM-007 带看路线重开保留分段备注，局部优化不重写冻结段', async ({ page }, info) => {
  const s = await startNarrationWebServices({ batch: 'jmroute', screenshotDir: info.outputPath('route') })
  try {
    const { blocked } = await openNarration(page, s)
    const field = (key: string) => page.getByTestId(key)
    const id = await planTour(page)
    const writes: unknown[] = []
    page.on('request', (r) => {
      if (r.method() !== 'GET' && /\/tour(?:\/optimize)?$/u.test(new URL(r.url()).pathname))
        writes.push(r.postDataJSON())
    })
    const notes = field('tour-plan-notes-0')
    await notes.fill('旧要求')
    await notes.fill('停在生产区门口')
    await clickAndAwait(page, field('tour-plan-save'), 'PUT', '/tour', 200)
    await expect(field('tour-route-version')).toHaveText('路线 v3')
    await freezeSegmentViaApi(s, id, 0)
    await reloadAndOpenTourTask(page, s, id)
    await expect(notes).toHaveValue('停在生产区门口')
    await expect(notes).toBeDisabled()
    const route = await field('tour-segment-route-0').innerText()
    await clickAndAwait(page, field('tour-optimize-pending'), 'POST', '/tour/optimize', 200)
    await expect(field('narration-task-version')).toHaveText('v5')
    await expect(field('tour-segment-route-0')).toHaveText(route)
    await expect(notes).toHaveValue('停在生产区门口')
    expect(writes).toHaveLength(2)
    expect(writes[0]).toMatchObject({
      expectedVersion: 2,
      plan: [expect.objectContaining({ notes: '停在生产区门口' }), expect.anything(), expect.anything()],
    })
    expect(writes[1]).toEqual({ expectedVersion: 4 })
    const history = await getTourHistoryApi(s, id)
    expect(history.body).toMatchObject({
      operations: expect.arrayContaining([
        expect.objectContaining({ kind: 'optimize_pending', unchanged_segments: [0] }),
      ]),
    })
    expect(blocked).toEqual([])
    await s.screenshot(page, 'optimized.png')
  } finally {
    await s.close()
  }
})

test('JM-008/015 带看换装重开后移除副本产品不影响原任务', async ({ page }, info) => {
  const services = await startNarrationWebServices({
    media: true,
    batch: 'jmcopy',
    screenshotDir: info.outputPath('copy'),
  })
  try {
    const { blocked, traffic } = await openNarration(page, services)
    const taskId = await planTour(page)
    for (const i of [0, 1, 2])
      await page.getByTestId('tour-plan-outfit-' + i).selectOption(i === 2 ? 'custom' : 'base')
    await page.getByTestId('tour-plan-outfit-custom-2').fill('红色连衣裙')
    await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', '/tour', 200)
    await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
    await verifyReferenceBindings(page, { services, taskId })
    const [grant] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/references/product/read-grants')),
      page.getByTestId('jm-ref-product-preview').click(),
    ])
    const video = page.getByTestId('jm-ref-product-preview-media')
    await expect(video).toHaveAttribute('data-kind', 'video')
    const payload: unknown = await grant.json()
    expect(payload).toMatchObject({ grant: { url: await video.getAttribute('src'), purpose: 'preview' } })
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight]))
      .toEqual([320, 320])
    await page.reload({ waitUntil: 'networkidle' })
    await verifyWardrobeFlow(page, { services, taskId })
    const copy = await verifyCopyFlow(page, { services, sourceTaskId: taskId, traffic })
    const original = await getReferenceStateApi(services, taskId)
    await clickTaskItem(page, copy)
    await clickAndAwait(
      page,
      page.getByTestId('jm-ref-product-remove'),
      'POST',
      '/references/product/remove',
      200,
    )
    await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已移除')
    expect(await getReferenceStateApi(services, copy)).toMatchObject({
      references: { product: { status: 'removed' }, person: { status: 'active' } },
    })
    expect(await getReferenceStateApi(services, taskId)).toEqual(original)
    expect(
      traffic.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/copy-appearance')),
    ).toHaveLength(1)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
