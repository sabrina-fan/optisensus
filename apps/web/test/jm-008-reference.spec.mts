import { expect, test } from '@playwright/test'
import { assertNoSecretLeak, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  getNarrationTaskApi,
  getReferenceStateApi,
  listAt,
  recordAt,
} from './support/jm-008-reference-web-flow.mts'
import {
  asObject,
  clickTaskItem,
  createTourWithOutfits,
  numberArray,
  openNarration,
  textOf,
} from './support/jm-008-reference-web-common.mts'
import { verifyReferenceBindings } from './support/jm-008-reference-web-bindings.mts'
import { verifyCopyFlow } from './support/jm-008-reference-web-copy.mts'
import { verifyWardrobeFlow } from './support/jm-008-reference-web-wardrobe.mts'

let services: NarrationWebServices
let sourceTaskId = ''
let copiedTaskId = ''

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    screenshotDir: '.scratch/delivery/evidence/JM-008',
    label: 'JM-008',
    batch: 'jm008web',
    email: 'web-jm-008-owner@example.test',
    viewerEmail: 'web-jm-008-viewer@example.test',
    media: true,
  })
})

test.afterAll(async () => {
  await services?.close()
})

test('人物/产品/服装参考上传、裁切裁短、替换只失效受影响分段', async ({ page }) => {
  test.setTimeout(240_000)
  const { blocked, traffic } = await openNarration(page, services)
  const taskId = await createTourWithOutfits(page)
  sourceTaskId = taskId
  await verifyReferenceBindings(page, { services, taskId })

  const refs = recordAt(await getReferenceStateApi(services, taskId), 'references')
  const person = asObject(refs.person, 'person')
  const product = asObject(refs.product, 'product')
  const wardrobe = asObject(refs.wardrobe, 'wardrobe')
  expect(textOf(person, 'status')).toBe('active')
  expect(person.revision).toBe(1)
  expect(textOf(recordAt(person, 'processed'), 'version')).toBe('head-motion-v2-min-pixels')
  expect(textOf(recordAt(product, 'processed'), 'version')).toBe('video-crop-v1')
  expect(product.revision).toBe(2)
  expect(textOf(recordAt(wardrobe, 'processed'), 'version')).toBe('wardrobe-crop-v1')
  const productHistory = listAt(product, 'history').map((entry) => asObject(entry, 'historyEntry'))
  expect(productHistory.map((entry) => textOf(entry, 'event'))).toEqual(['bound', 'replaced'])
  expect(numberArray(productHistory[1]?.stale_segment_indexes)).toEqual([1, 2])
  const task = await getNarrationTaskApi(services, taskId)
  expect(task.version).toBe(7)
  expect(task.budget).toBe(300)
  expect(task.spent).toBe(0)

  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('首段上衣提取缓存、同服装复用、低清重选、换首段重算、越权拒绝与复制换装一致性', async ({ page }) => {
  test.setTimeout(360_000)
  const { blocked, traffic } = await openNarration(page, services)
  await verifyWardrobeFlow(page, { services, taskId: sourceTaskId })
  copiedTaskId = await verifyCopyFlow(page, { services, sourceTaskId, traffic })
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('viewer 只读查看参考素材与复制换装关系且无写请求', async ({ page }) => {
  const { blocked, traffic } = await openNarration(page, services, false)
  await clickTaskItem(page, copiedTaskId)
  await waitNarrationPage(page, services, false)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  await expect(page.getByTestId('jm-reference-readonly')).toHaveText('只读模式：仅可查看参考素材与换装关系')
  await expect(page.getByTestId('jm-ref-person-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('jm-ref-wardrobe-status')).toHaveText('已绑定 r1')
  await expect(page.getByTestId('jm-appearance-copy-item')).toHaveCount(1)
  await expect(page.getByTestId('jm-appearance-copy-budget')).toContainText(
    '复制不计费（copied_without_charge）',
  )
  await expect(page.getByTestId('jm-appearance-copy-prompt-history')).toContainText('无提示词修改历史')
  await expect(page.getByTestId('jm-appearance-copy-map-2')).toHaveAttribute('data-changed', 'true')
  await expect(page.getByTestId('jm-appearance-copy-reference')).toHaveCount(6)

  const disabledControls = [
    'jm-ref-person-crop-x',
    'jm-ref-person-crop-y',
    'jm-ref-person-crop-width',
    'jm-ref-person-crop-height',
    'jm-ref-person-trim-start',
    'jm-ref-person-trim-duration',
    'jm-ref-person-input',
    'jm-ref-person-upload',
    'jm-ref-person-attach-version',
    'jm-ref-person-attach',
    'jm-ref-person-remove',
    'jm-ref-person-preview',
    'jm-reference-reconfirm-button',
    'jm-ref-product-preview',
    'jm-ref-wardrobe-preview',
    'jm-wardrobe-crop-x',
    'jm-wardrobe-crop-y',
    'jm-wardrobe-crop-width',
    'jm-wardrobe-crop-height',
    'jm-wardrobe-extract',
    'jm-wardrobe-preview',
    'jm-appearance-copy-name',
    'jm-appearance-copy-mode-2',
    'jm-appearance-copy-mode-3',
    'jm-appearance-copy-submit',
  ]
  for (const testId of disabledControls) {
    await expect(page.getByTestId(testId), testId).toBeDisabled()
  }
  await page.getByTestId('jm-reference-panel').scrollIntoViewIfNeeded()
  await services.screenshot(page, '12-viewer-readonly.png')

  const writes = traffic.requests.filter((request) => {
    const url = new URL(request.url)
    return (
      url.origin === new URL(services.webBase).origin &&
      url.pathname.startsWith('/api/workbench/') &&
      request.method !== 'GET'
    )
  })
  expect(writes).toEqual([])
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})
