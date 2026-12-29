import { test, expect } from '@playwright/test'
import {
  capabilitiesPayload,
  configVersion,
  deferred,
  grantPayload,
  orderRow,
  pendingTask,
  preflightPayload,
  prepareHarness,
  recoveringTask,
  resultPayload,
  succeededTask,
  unknownFee,
} from './ui-project-video-foundation-fixtures.spec.mts'
import {
  expectModel,
  openVideo,
  seedTasks,
  setScope,
  setupHarness,
  storedTasks,
} from './ui-project-video-foundation-harness.spec.mts'

test.beforeAll(() => prepareHarness())

test('切换项目隔离迟到的能力、素材与旧项目草稿', async ({ page }) => {
  const aStarted = deferred()
  const aGate = deferred()
  const traffic = await setupHarness(page, {
    capabilities: async (context) => {
      if (context.workspaceId === 'ws-a') {
        aStarted.resolve()
        await aGate.promise
        return capabilitiesPayload(context, '模型 A')
      }
      return capabilitiesPayload(context, context.workspaceId === 'ws-b' ? '模型 B' : '模型 C')
    },
  })
  await aStarted.promise
  await setScope(page, { workspaceId: 'ws-b', projectId: 'p-b' })
  await expectModel(page, '模型 B')
  await page.getByTestId('video-param-prompt').fill('B 项目草稿')
  await setScope(page, { workspaceId: 'ws-c', projectId: 'p-c' })
  await expectModel(page, '模型 C')
  await expect.soft(page.getByTestId('video-param-prompt')).toHaveValue('')

  aGate.resolve()
  await page.waitForTimeout(200)
  await expect.soft(page.getByTestId('video-model-select').locator('option:checked')).toContainText('模型 C')
  await expect.soft(page.getByTestId('video-param-prompt')).toHaveValue('')
  const quick = page.getByRole('combobox', { name: '从项目素材添加' })
  await expect.soft(quick.locator('option').nth(1)).toContainText('p-c 项目素材')
  expect(traffic.blocked).toEqual([])
})

test('切换账号隔离本地任务与上一账号草稿', async ({ page }) => {
  await seedTasks(page, 'ws-a', 'p-a', [succeededTask()])
  const traffic = await setupHarness(page)
  await openVideo(page)
  await expect(page.getByTestId('video-task-item')).toHaveCount(1)
  await page.getByTestId('video-param-prompt').fill('账号 A 草稿')

  await setScope(page, { storageScope: 'account-b' })
  await expectModel(page, '合成模型 ws-a')
  await expect.soft(page.getByTestId('video-task-item')).toHaveCount(0)
  await expect.soft(page.getByTestId('video-param-prompt')).toHaveValue('')

  await setScope(page, { storageScope: 'account-a' })
  await expectModel(page, '合成模型 ws-a')
  await expect.soft(page.getByTestId('video-task-item')).toHaveCount(1)
  expect(traffic.submits).toEqual([])
  expect(traffic.blocked).toEqual([])
})

test('撤权中止预检且重复点击不增加报价、派单或本地任务', async ({ page }) => {
  const preflightStarted = deferred()
  const preflightGate = deferred()
  let preflights = 0
  const traffic = await setupHarness(page, {
    preflight: async (context) => {
      preflights += 1
      preflightStarted.resolve()
      await preflightGate.promise
      return preflightPayload(context)
    },
  })
  await openVideo(page)
  await page.getByTestId('video-param-prompt').fill('撤权前草稿')
  await expect(page.getByTestId('video-submit')).toBeEnabled()
  await page.getByTestId('video-submit').evaluate((node) => {
    const button = node as HTMLButtonElement
    button.click()
    button.click()
  })
  await preflightStarted.promise
  expect(preflights).toBe(1)
  await setScope(page, { canWrite: false })
  await expect(page.getByTestId('video-readonly-note')).toBeVisible()
  await expect(page.getByTestId('video-submit')).toBeDisabled()
  preflightGate.resolve()
  await page.waitForTimeout(250)
  expect(traffic.quotes).toEqual([])
  expect(traffic.submits).toEqual([])
  await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
  await expect(page.getByTestId('video-task-item')).toHaveCount(0)
  expect(await storedTasks(page, 'ws-a', 'p-a')).toEqual([])
  expect(traffic.blocked).toEqual([])
})

test('确认弹窗打开后撤权会关闭且不发起派单', async ({ page }) => {
  const traffic = await setupHarness(page)
  await openVideo(page)
  await page.getByTestId('video-param-prompt').fill('打开报价后撤权')
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-cost-confirm')).toBeVisible()
  await setScope(page, { canWrite: false })
  await expect(page.getByTestId('video-readonly-note')).toBeVisible()
  await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0, { timeout: 2000 })
  await page.waitForTimeout(150)
  expect(traffic.submits).toEqual([])
  expect(await storedTasks(page, 'ws-a', 'p-a')).toEqual([])
  expect(traffic.blocked).toEqual([])
})

test('提交中切换项目保留原项目可恢复任务且不污染新项目', async ({ page }) => {
  const submitStarted = deferred()
  const submitGate = deferred()
  const traffic = await setupHarness(page, {
    submit: async () => {
      submitStarted.resolve()
      await submitGate.promise
      return resultPayload({ status: 'succeeded', invocationId: 'inv-inflight' })
    },
  })
  await openVideo(page)
  await page.getByTestId('video-param-prompt').fill('提交中切项目')
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-cost-confirm')).toBeVisible()
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await submitStarted.promise
  const beforeSwitch = await storedTasks(page, 'ws-a', 'p-a')
  expect(beforeSwitch).toHaveLength(1)
  expect(beforeSwitch[0]?.status).toBe('submitting')

  await setScope(page, { workspaceId: 'ws-b', projectId: 'p-b' })
  await expectModel(page, '合成模型 ws-b')
  submitGate.resolve()
  await page.waitForTimeout(250)
  await expect.soft(page.getByTestId('video-notice')).toHaveCount(0)
  await expect.soft(page.getByTestId('video-task-item')).toHaveCount(0)
  expect(await storedTasks(page, 'ws-b', 'p-b')).toEqual([])
  const afterSwitch = await storedTasks(page, 'ws-a', 'p-a')
  expect(afterSwitch).toHaveLength(1)
  expect(afterSwitch[0]?.status).toBe('submitting')
  expect(traffic.submits).toHaveLength(1)
  expect(traffic.blocked).toEqual([])
})

test('播放授权迟到时切项目不显示旧项目播放器', async ({ page }) => {
  await seedTasks(page, 'ws-a', 'p-a', [succeededTask()])
  const grantStarted = deferred()
  const grantGate = deferred()
  const traffic = await setupHarness(page, {
    readGrant: async () => {
      grantStarted.resolve()
      await grantGate.promise
      return grantPayload({ purpose: 'preview', versionId: 'av_sim_abc', url: '/media/late-preview.mp4' })
    },
  })
  await openVideo(page)
  await page.getByTestId('video-result-play').click()
  await grantStarted.promise
  await setScope(page, { workspaceId: 'ws-b', projectId: 'p-b' })
  await expectModel(page, '合成模型 ws-b')
  grantGate.resolve()
  await page.waitForTimeout(250)
  await expect.soft(page.getByTestId('video-preview-panel')).toHaveCount(0)
  await expect.soft(page.getByTestId('video-notice')).toHaveCount(0)
  expect.soft(traffic.media).toEqual([])
  expect(traffic.blocked).toEqual([])
})

test('播放与下载拒绝错误版本或用途的读取授权，不请求媒体也不触发下载', async ({ page }) => {
  await seedTasks(page, 'ws-a', 'p-a', [succeededTask()])
  const traffic = await setupHarness(page, {
    readGrant: (context) => {
      if (context.body.purpose === 'preview') {
        return grantPayload({ purpose: 'preview', versionId: 'wrong-version', url: '/media/wrong-play.mp4' })
      }
      return grantPayload({ purpose: 'preview', versionId: 'av_sim_abc', url: '/media/wrong-download.mp4' })
    },
  })
  await openVideo(page)
  await page.getByTestId('video-result-play').click()
  await expect.poll(() => traffic.readGrants.length).toBe(1)
  await page.waitForTimeout(150)
  await expect.soft(page.getByTestId('video-preview-panel')).toHaveCount(0, { timeout: 800 })
  await expect.soft(page.getByTestId('video-notice')).toHaveAttribute('data-tone', 'error', { timeout: 800 })

  await page.getByTestId('video-result-download').click()
  await expect.poll(() => traffic.readGrants.length).toBe(2)
  await page.waitForTimeout(150)
  await expect.soft(page.getByTestId('video-notice')).toContainText('下载失败', { timeout: 800 })
  expect.soft(traffic.media).toEqual([])
  expect.soft(traffic.downloads).toBe(0)
  expect(traffic.blocked).toEqual([])
})

test('乱序查单回执不会覆盖较新的成功结果，未知费用仍保持未知', async ({ page }) => {
  const task = pendingTask()
  await seedTasks(page, 'ws-a', 'p-a', [task])
  const firstStarted = deferred()
  const firstGate = deferred()
  let collects = 0
  const traffic = await setupHarness(page, {
    orders: () => ({ status: 'ok', orders: [orderRow(task)] }),
    collect: async (context) => {
      collects += 1
      if (collects === 1) {
        firstStarted.resolve()
        await firstGate.promise
        return resultPayload({ status: 'pending', invocationId: String(context.body.invocationId) })
      }
      return resultPayload({
        status: 'succeeded',
        invocationId: String(context.body.invocationId),
        fee: unknownFee,
      })
    },
  })
  await openVideo(page)
  await expect(page.getByTestId('video-result-play')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '查询原单' })).toBeVisible()
  await page.getByTestId('video-task-collect').evaluate((node) => {
    const button = node as HTMLButtonElement
    button.click()
    button.click()
  })
  await firstStarted.promise
  await page.waitForTimeout(50)
  expect(collects).toBe(1)

  await page.getByRole('button', { name: '查询原单' }).click()
  await expect.poll(() => collects).toBe(2)
  const status = page.getByTestId('video-task-status')
  await expect(status).toHaveAttribute('data-status', 'succeeded', { timeout: 3000 })
  await expect(page.getByTestId('video-result')).toHaveCount(1)
  await expect(page.getByTestId('video-task-panel')).toContainText('费用未知，实扣可能超出预算')
  await expect(page.getByTestId('video-task-panel')).not.toContainText('¥0')

  firstGate.resolve()
  await page.waitForTimeout(250)
  await expect.soft(status).toHaveAttribute('data-status', 'succeeded')
  await expect.soft(page.getByTestId('video-result')).toHaveCount(1)
  await expect.soft(page.getByTestId('video-task-panel')).toContainText('费用未知，实扣可能超出预算')
  expect(traffic.submits).toEqual([])
  expect(traffic.recovers).toEqual([])
  expect(traffic.blocked).toEqual([])
})

test('恢复原单遇到模型版本漂移时停止报价和派单', async ({ page }) => {
  await seedTasks(page, 'ws-a', 'p-a', [recoveringTask()])
  const traffic = await setupHarness(page, {
    preflight: (context) => preflightPayload(context, configVersion),
    recover: () => ({ code: 'VIDEO_ORDER_NOT_FOUND', message: '未找到本项目的视频原单' }),
  })
  await openVideo(page)
  await expect(page.getByTestId('video-task-recover')).toBeVisible()
  await page.getByTestId('video-task-recover').click()
  await expect.poll(() => traffic.recovers.length).toBe(1)
  await expect
    .poll(async () => {
      if (traffic.quotes.length > 0) return true
      const error = await page
        .getByTestId('video-task-error')
        .innerText()
        .catch(() => '')
      return error.includes('预检模型版本或提示词不匹配')
    })
    .toBe(true)
  if ((await page.getByTestId('video-cost-confirm').count()) > 0) await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  expect.soft(traffic.quotes).toEqual([])
  expect.soft(traffic.submits).toEqual([])
  await expect.soft(page.getByTestId('video-task-error')).toContainText('预检模型版本或提示词不匹配')
  expect(traffic.blocked).toEqual([])
})
