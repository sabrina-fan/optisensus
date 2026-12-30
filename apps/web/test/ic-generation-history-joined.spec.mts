import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { syntheticPng } from '../../api/test/support/assets-http-flow.mts'
import { test, expect, type Page, type Locator } from '@playwright/test'
import {
  blockLocal,
  expectSucceededTask,
  fillImageForm,
  loginImageUser,
  openImageWorkbench,
  recordGenerationTraffic,
  submitImageForm,
} from './support/ic-007-image-flow.mts'
import {
  IC007_PROFILES,
  IC007_VIEWER_EMAIL,
  setupImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'
import { setupVideoRuntime, submitInvocationsOf } from './support/ic-008-video-runtime.mts'
import { loginOwner } from './support/ic-008-video-flow.mts'
import {
  fillFullReferenceForm,
  submitExpectSuccess,
  verifyArchivedResult,
} from './support/ic-008-video-archive-flow.mts'
import { removeMember } from './support/permissions-web-api.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'

// 生成回执不含 compute_ms。原图旧账与视频人民币账分别按原单位仅核本单计费。
async function pricedGeneration(
  runtime:
    | Awaited<ReturnType<typeof setupImageCreationRuntime>>
    | Awaited<ReturnType<typeof setupVideoRuntime>>,
  model: string,
) {
  const common = {
    workspaceId: runtime.workspaceId,
    workbench: 'ic' as const,
    operation: 'media.generate',
    model,
  }
  if (model === 'vendor-l-ic-image-v1') {
    return configureWebModelBudget(runtime.services.apiBase, runtime.owner, {
      ...common,
      terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
    })
  }
  await configureWebModelBudget(runtime.services.apiBase, runtime.owner, {
    ...common,
    limitAmountCny: { currency: 'CNY', amount: '1.000000' },
    terms: [
      {
        unit: 'provider_fee_micros',
        estimateAmount: 100,
        estimateAmountCny: { currency: 'CNY', amount: '0.000100' },
      },
    ],
  })
}

function history(page: Page) {
  return page.getByRole('region', { name: '项目生成历史' })
}

function button(panel: Locator, name: string) {
  return panel.getByRole('button', { name, exact: true })
}

async function show(panel: Locator, view: string, count: number) {
  await button(panel, view).click()
  await expect(button(panel, view)).toHaveAttribute('aria-pressed', 'true')
  if (count === 0) await expect(panel).toContainText('本页暂无记录')
  await expect(panel.getByRole('article')).toHaveCount(count)
}

async function change(panel: Locator, action: string) {
  const select = panel.getByRole('article').getByRole('checkbox')
  await expect(select).toBeVisible()
  await select.check()
  if (action === '移至回收站') panel.page().once('dialog', (dialog) => dialog.accept())
  const done = panel
    .page()
    .waitForResponse((res) => res.url().endsWith('/generation-history') && res.request().method() === 'POST')
  await button(panel, action).click()
  expect((await done).status()).toBe(200)
  await expect(panel).toContainText('本页暂无记录')
}

async function createImage(page: Page) {
  const prompt = '生成历史交叉验证，保留合成蓝白图'
  const profileKey = IC007_PROFILES.standard
  const aspectRatio = '16:9'
  await fillImageForm(page, { prompt, profileKey, aspectRatio, countInput: '2' })
  await submitImageForm(page)
  const files = await expectSucceededTask(page, {
    prompt,
    profileKey,
    aspectRatio,
    count: 2,
    referenceAssetIds: [],
  })
  const panel = history(page)
  await expect(panel.getByRole('article')).toHaveCount(1)
  for (const file of files) await expect(panel).toContainText(file.versionId)
  await expect(panel.getByRole('button', { name: /^下载 / })).toHaveCount(2)
  return files
}

async function downloadImages(
  page: Page,
  runtime: Awaited<ReturnType<typeof setupImageCreationRuntime>>,
  files: Awaited<ReturnType<typeof createImage>>,
) {
  const panel = history(page)
  const downloads = files.map(({ versionId, byteSize }, index) => {
    const fileName = 'generated-' + versionId + '.png'
    const bytes = syntheticPng(index + 1, Number(byteSize))
    runtime.services.assets.seedUnregisteredVersion({
      ownerNamespace: runtime.namespace,
      versionId,
      bytes,
      contentType: 'image/png',
      fileName,
    })
    return { bytes, fileName }
  })
  await button(panel, '批量下载').click()
  await panel.getByRole('checkbox', { name: '全选本页文件' }).check()
  const delivered = downloads.map(({ fileName }) =>
    page.waitForEvent('download', {
      predicate: (download) => download.suggestedFilename() === fileName,
      timeout: 12000,
    }),
  )
  const [received] = await Promise.all([Promise.all(delivered), button(panel, '下载所选（2）').click()])
  for (const [i, download] of received.entries()) {
    assert.deepEqual(await readFile(await download.path()), downloads[i]!.bytes)
  }
  await button(panel, '退出多选').click()
}

async function recycleAndRestore(admin: Locator, member: Locator, screenshot: string) {
  const page = admin.page()
  await show(admin, '我隐藏的', 1)
  await change(admin, '移至回收站')
  await button(member, '刷新历史').click()
  await expect(member).toContainText('本页暂无记录')
  await show(admin, '项目回收站', 1)
  await expect(admin).toContainText('保护至')
  await admin.screenshot({ path: screenshot })
  await change(admin, '恢复到项目')
  await show(admin, '我隐藏的', 1)
  await change(admin, '恢复显示')
  await show(admin, '项目记录', 1)
  await expect(page.getByTestId('image-archived-artifact')).toHaveCount(2)
  await button(member, '刷新历史').click()
  await expect(member.getByRole('article')).toHaveCount(1)
}

async function revokeViewer(viewer: Page, runtime: Awaited<ReturnType<typeof setupImageCreationRuntime>>) {
  const member = history(viewer)
  await removeMember(
    runtime.services.apiBase,
    runtime.owner.cookie,
    runtime.workspaceId,
    runtime.viewer.userId,
  )
  const denied = viewer.waitForResponse(
    (r) => r.url().includes('/generation-history?') && r.status() === 403,
    { timeout: 10000 },
  )
  await button(member, '刷新历史').click()
  await denied
  await expect(member).toHaveCount(0)
  await expect(viewer.getByText('账号或项目权限已变化，请重新进入项目。')).toBeVisible()
}

test('IC-007 模型出图但旧账缺计算用量时，历史仍保护原单和素材', async ({ page }) => {
  const runtime = await setupImageCreationRuntime()
  try {
    const forbidden = await blockLocal(page, runtime)
    await loginImageUser(page, runtime)
    await openImageWorkbench(page, runtime)
    const files = await createImage(page)
    const panel = history(page)
    await expect(panel).toContainText('原单待核，已保护')
    await expect(panel.getByRole('article').getByRole('checkbox')).toHaveCount(0)
    await expect(button(panel, '批量下载')).toBeVisible()
    await downloadImages(page, runtime, files)
    await expect(panel).toContainText('原单待核，已保护')
    assert.deepEqual(forbidden, [])
  } finally {
    await runtime.close()
  }
})

test('IC-007 同项目双账号核对新生成两图、个人隐藏、项目回收恢复与撤权，不重投', async ({
  browser,
  page,
}, info) => {
  const runtime = await setupImageCreationRuntime(true)
  const viewer = await browser.newPage({ serviceWorkers: 'block' })
  try {
    const forbidden = await blockLocal(page, runtime)
    await pricedGeneration(runtime, 'vendor-l-ic-image-v1')
    const external = await blockLocal(viewer, runtime)
    await loginImageUser(page, runtime)
    await openImageWorkbench(page, runtime)
    const traffic = recordGenerationTraffic(page)
    const files = await createImage(page)
    await downloadImages(page, runtime, files)
    const admin = history(page),
      member = history(viewer)
    await admin.screenshot({ path: info.outputPath('image.png') })
    await change(admin, '仅我隐藏')
    await page.reload({ waitUntil: 'networkidle' })
    await expect(admin).toContainText('本页暂无记录')
    await expect(page.getByTestId('image-archived-artifact')).toHaveCount(0)
    await loginImageUser(viewer, runtime, IC007_VIEWER_EMAIL)
    await openImageWorkbench(viewer, runtime, false)
    await expect(member.getByRole('article')).toContainText('项目成员')
    await expect(button(member, '项目回收站')).toHaveCount(0)
    await recycleAndRestore(admin, member, info.outputPath('recycle.png'))
    await revokeViewer(viewer, runtime)
    assert.equal(traffic.submits.length, 1)
    assert.deepEqual([...forbidden, ...external], [])
  } finally {
    await viewer.close()
    await runtime.close()
  }
})

test('IC-008 核价生成、版本化视频与历史同版，隐藏后刷新恢复不补单', async ({ page }, info) => {
  const runtime = await setupVideoRuntime()
  try {
    await loginOwner(page, runtime)
    await pricedGeneration(runtime, 'vendor-l-video-ic-v1')
    const simulator = runtime.services.modelSimulator
    const before = {
      operationsBefore: simulator.operations.length,
      requestsBefore: simulator.requests.length,
    }
    await fillFullReferenceForm(page, '合成 IC-008 海边日落镜头')
    const task = await submitExpectSuccess(page)
    const archived = await verifyArchivedResult({ runtime, task, simulator, before })
    const panel = history(page)
    await expect(panel).toContainText(archived.fileName)
    await panel.screenshot({ path: info.outputPath('video.png') })
    await change(panel, '仅我隐藏')
    await page.reload({ waitUntil: 'networkidle' })
    await expect(panel).toContainText('本页暂无记录')
    await expect(page.getByTestId('video-task-item')).toHaveCount(0)
    await show(panel, '我隐藏的', 1)
    await change(panel, '恢复显示')
    await show(panel, '项目记录', 1)
    await expect(page.getByTestId('video-result').first()).toHaveAttribute(
      'data-version-id',
      archived.versionId,
    )
    expect(submitInvocationsOf(simulator, before.operationsBefore)).toHaveLength(1)
    assert.deepEqual(runtime.services.blocked, [])
  } finally {
    await runtime.close()
  }
})
