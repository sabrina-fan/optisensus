import { expect, test, type Page } from '@playwright/test'
import { assertNoSecretLeak, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  getNarrationTaskApi,
  getReferenceStateApi,
  syntheticReferenceVideo,
  listAt,
  recordAt,
} from './support/jm-008-reference-web-flow.mts'
import {
  EXTRACT_CROP_CHANGED,
  fillCrop,
  uploadReference,
  asObject,
  clickTaskItem,
  clickAndConfirm,
  createTourWithOutfits,
  numberArray,
  openNarration,
  textOf,
} from './support/jm-008-reference-web-common.mts'
import { verifyReferenceBindings } from './support/jm-008-reference-web-bindings.mts'
import { createSegmentReviewTask, uploadClipThroughUi } from './support/jm-013-segment-review-web-flow.mts'
import { createJm004Task } from './support/jm-004-transcription-web-flow.mts'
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
  expect(numberArray(productHistory[1]?.stale_segment_indexes)).toEqual([0, 1, 2])
  const task = await getNarrationTaskApi(services, taskId)
  expect(task.version).toBe(7)
  expect(task.budget).toBe(300_000_000)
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

async function assertLockedReferences(page: Page): Promise<void> {
  for (const role of ['person', 'product', 'wardrobe']) {
    for (const field of ['input', 'crop-x', 'upload', 'attach-version', 'attach', 'remove']) {
      await expect(page.getByTestId(`jm-ref-${role}-${field}`)).toBeDisabled()
    }
  }
  await expect(page.getByTestId('jm-reference-locked')).toContainText('重新制作（保存历史）')
  await expect(page.getByTestId('narration-task-restart')).toBeEnabled()
}

test('JM-008 带看副本生成前替换产品并重新确认，导入首段后可复制换装', async ({ page }) => {
  const { blocked } = await openNarration(page, services)
  await clickTaskItem(page, copiedTaskId)
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r1')
  await uploadReference(page, 'product', {
    name: '新产品.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticReferenceVideo({ width: 320, height: 320, seconds: 3, color: 'green' }),
  })
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r2')
  await expect(page.getByTestId('jm-reference-reconfirm-status')).toHaveAttribute('data-stale', '0,1,2')
  const response = await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-reference-reconfirm-button'),
    method: 'POST',
    suffix: '/references/reconfirm',
    status: 200,
  })
  expect(await response.json()).toMatchObject({
    confirmed_segment_indexes: [0, 1, 2],
    unchanged_segment_indexes: [],
    pending_reconfirm_segment_indexes: [],
  })
  await expect(page.getByTestId('narration-notice')).toContainText('已重新确认受影响分段')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expect(page.getByTestId('jm-reference-reconfirm-button')).toBeDisabled()
  await expect(page.getByTestId('segment-file-input-0')).toBeEnabled()
  await uploadClipThroughUi(
    page,
    0,
    {
      name: '带看首段.mp4',
      mimeType: 'video/mp4',
      buffer: syntheticReferenceVideo({ width: 720, height: 1280, seconds: 4, color: 'blue', audioHz: 440 }),
    },
    201,
  )
  await assertLockedReferences(page)
  await page.getByTestId('jm-appearance-copy-name').fill('锁定后换装副本')
  await page.getByTestId('jm-appearance-copy-mode-2').selectOption('custom')
  await page.getByTestId('jm-appearance-copy-custom-2').fill('绿色外套')
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-appearance-copy-submit'),
    method: 'POST',
    suffix: '/copy-appearance',
    status: 201,
  })
  await expect(page.getByTestId('narration-task-name')).toHaveValue('锁定后换装副本')
  await expect(page.getByTestId('jm-ref-product-input')).toBeEnabled()
  expect(blocked).toEqual([])
})

test('JM-008 只读成员打开已锁定的带看任务不能预览、提取、复制或重制', async ({ page }) => {
  const { blocked, traffic } = await openNarration(page, services, false)
  await clickTaskItem(page, copiedTaskId)
  await expect(page.getByTestId('jm-reference-locked')).toBeVisible()
  await expect(page.getByTestId('jm-ref-product-status')).toHaveText('已绑定 r2')
  for (const id of [
    'jm-ref-person-input',
    'jm-ref-product-preview',
    'jm-wardrobe-extract',
    'jm-appearance-copy-submit',
    'narration-task-restart',
  ]) {
    await expect(page.getByTestId(id)).toBeDisabled()
  }
  expect(traffic.requests.filter((r) => r.method !== 'GET' && r.url.includes('/api/workbench/'))).toEqual([])
  expect(blocked).toEqual([])
})

test('JM-008 口播仅有花费也锁定全部参考，不提供带看换装入口', async ({ page }) => {
  const { blocked, traffic } = await openNarration(page, services)
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('jm-reference-needs-task')).toBeVisible()
  await expect(page.getByTestId('jm-reference-panel').locator('input, button')).toHaveCount(0)
  const taskId = await createJm004Task(page)
  await expect(page.getByTestId('jm-ref-person-input')).toBeEnabled()
  const task = await getNarrationTaskApi(services, taskId)
  await page.route(
    `${services.webBase}/api/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks/${taskId}`,
    async (route) => {
      await route.fulfill({
        json: {
          status: 'ok',
          task: { ...task, spent: 1, spent_cny: { currency: 'CNY', amount: '0.000001' } },
        },
      })
    },
  )
  await clickTaskItem(page, taskId)
  await assertLockedReferences(page)
  await expect(page.getByTestId('jm-reference-locked')).not.toContainText('复制换装')
  expect(traffic.requests.filter((r) => r.method !== 'GET' && r.url.includes('/references/'))).toEqual([])
  expect(blocked).toEqual([])
})

test('JM-008 口播零花费导入首段后，未绑定的参考也不能新增', async ({ page }) => {
  const taskId = await createSegmentReviewTask(services, {
    name: 'JM-008 手动导入口播',
    segments: ['合成口播首段', '合成口播后段'],
  })
  const { blocked } = await openNarration(page, services)
  await clickTaskItem(page, taskId)
  await expect(page.getByTestId('jm-ref-wardrobe-input')).toBeEnabled()
  await uploadClipThroughUi(
    page,
    0,
    {
      name: '首段.mp4',
      mimeType: 'video/mp4',
      buffer: syntheticReferenceVideo({ width: 720, height: 1280, seconds: 4, color: 'teal', audioHz: 440 }),
    },
    201,
  )
  const task = await getNarrationTaskApi(services, taskId)
  expect(task.spent).toBe(0)
  expect((await getReferenceStateApi(services, taskId)).locked).toBe(true)
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${String(task.version)}`)
  await assertLockedReferences(page)
  expect(blocked).toEqual([])
})

async function verifyLockedExtraction(page: Page) {
  await fillCrop(page, 'jm-wardrobe', EXTRACT_CROP_CHANGED)
  // 暂停本机提取请求，核对响应返回前的操作权限。
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  const extractUrl = `${services.webBase}/api/workbench/workspaces/${services.workspaceId}/workbenches/jm/projects/${services.projectId}/jm/tasks/${sourceTaskId}/wardrobe/extract`
  await page.route(
    extractUrl,
    async (route) => {
      await paused
      await route.continue()
    },
    { times: 1 },
  )
  const pending = page.waitForResponse(extractUrl)
  await page.getByTestId('jm-wardrobe-extract').click()
  try {
    for (const id of [
      'jm-ref-product-preview',
      'jm-wardrobe-extract',
      'jm-appearance-copy-submit',
      'jm-ref-product-remove',
    ]) {
      await expect(page.getByTestId(id)).toBeDisabled()
    }
  } finally {
    release()
  }
  expect((await pending).status()).toBe(200)
  await expect(page.getByTestId('jm-wardrobe-last-result')).toHaveAttribute('data-frozen', '1')
  await expect(page.getByTestId('jm-appearance-copy-submit')).toBeEnabled()
  await assertLockedReferences(page)
}

test('JM-008 零花费导入第二段即锁定全任务，保留预览、首段提取、复制换装和重新制作', async ({
  page,
}, info) => {
  const { blocked, traffic } = await openNarration(page, services)
  await clickTaskItem(page, sourceTaskId)
  await expect(page.getByTestId('jm-ref-product-remove')).toBeEnabled()
  await page.getByTestId('jm-ref-product-attach-version').fill('pv_synthetic_pending')
  await expect(page.getByTestId('jm-ref-product-attach')).toBeEnabled()
  await uploadClipThroughUi(
    page,
    1,
    {
      name: '第二段.mp4',
      mimeType: 'video/mp4',
      buffer: syntheticReferenceVideo({ width: 720, height: 1280, seconds: 4, color: 'blue', audioHz: 440 }),
    },
    201,
  )
  const task = await getNarrationTaskApi(services, sourceTaskId)
  expect(task.spent).toBe(0)
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${String(task.version)}`)
  await assertLockedReferences(page)
  await expect(page.getByTestId('jm-reference-locked')).toContainText('复制换装')
  await expect(page.getByTestId('jm-ref-product-preview')).toBeEnabled()
  await expect(page.getByTestId('jm-wardrobe-extract')).toBeEnabled()
  await expect(page.getByTestId('jm-appearance-copy-submit')).toBeEnabled()
  await page.getByTestId('jm-reference-header').screenshot({ path: info.outputPath('reference-locked.png') })
  expect(traffic.requests.filter((r) => r.method !== 'GET' && r.url.includes('/references/'))).toEqual([])
  await clickAndConfirm({
    page,
    locator: page.getByTestId('jm-ref-product-preview'),
    method: 'POST',
    suffix: '/references/product/read-grants',
    status: 200,
  })
  await expect(page.getByTestId('jm-ref-product-preview-media')).toBeVisible()
  await verifyLockedExtraction(page)
  await page.getByTestId('narration-task-restart').click()
  await clickAndConfirm({
    page,
    locator: page.getByTestId('narration-restart-confirm-submit'),
    method: 'POST',
    suffix: `/tasks/${sourceTaskId}/restart`,
    status: 200,
  })
  await expect(page.getByTestId('narration-round-item')).toHaveAttribute('data-round-number', '1')
  expect((await getReferenceStateApi(services, sourceTaskId)).locked).toBe(false)
  await expect(page.getByTestId('jm-reference-locked')).toHaveCount(0)
  await expect(page.getByTestId('jm-ref-person-input')).toBeEnabled()
  await expect(page.getByTestId('jm-ref-product-attach-version')).toHaveValue('')
  expect(blocked).toEqual([])
})
