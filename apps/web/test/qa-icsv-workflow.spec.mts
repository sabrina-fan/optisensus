import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { videoBudget, videoPrice } from '../../api/test/support/ic-video-price.mts'
import { modelRequests, modelSubmitBody } from '../../api/test/support/script-video-http-model-helpers.mts'
import { seedDirectVideo, seedWorkflow, model } from '../../api/test/support/qa-icsv-workflow.mts'
import { runLoggedInFlow } from './support/ic-017-script-video-browser.mts'
import {
  setupScriptVideoRuntime,
  IC017_EMAIL,
  type ScriptVideoRuntime,
} from './support/ic-017-script-video-runtime.mts'
import {
  createCopyFromExample,
  openScriptVideoPage,
  editCopyFields,
  saveDraft,
  waitActionFailed,
  waitActionDone,
} from './support/ic-017-script-video-ui.mts'
import { root } from './support/identity-fixtures.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'

test('IC-017 仅展示发布且获准的工作流版本，保存后刷新恢复视频', async () => {
  const runtime = await setupScriptVideoRuntime()
  try {
    const sim = runtime.services.modelSimulator
    seedWorkflow(sim, runtime.namespace)
    await configureWebModelBudget(runtime.services.apiBase, runtime.owner, {
      workspaceId: runtime.workspaceId,
      workbench: 'ic',
      model,
      operation: 'media.generate',
    })
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page }) => {
        await openScriptVideoPage(page, runtime)
        await createCopyFromExample(page, '合成演示 · 视频工作流')
        await editCopyFields(page, { scriptsText: '横屏 8 秒\n旁白：早安' })
        await page.getByTestId('script-video-auto-generate').check()
        const profile = page.getByTestId('script-video-video-profile')
        await profile.selectOption('scene-flow')
        const flow = page.getByLabel('视频工作流版本')
        await expect(flow.locator('option')).toHaveText(['请选择工作流版本', 'scene.cut · v2.1'])
        await flow.selectOption({ label: 'scene.cut · v2.1' })
        await expect(page.getByTestId('script-video-copy-detail')).toContainText('保存后将调用工作流')
        await profile.selectOption('video-default')
        await expect(flow.locator('option:checked')).toContainText('不可用')
        await profile.selectOption('scene-flow')
        await page.getByTestId('script-video-save-button').click()
        await waitActionDone(page, 'save')
        await page.getByTestId('script-video-refresh-button').click()
        await expect(page.getByTestId('script-video-notice')).toContainText('已刷新副本到 v2')
        await expect(flow.locator('option:checked')).toHaveText('scene.cut · v2.1')
        const tasks = page.getByTestId('script-video-tasks')
        await expect(tasks.locator('[data-status=succeeded]')).toHaveCount(1)
        expect(sim.operations.map((op) => op.kind)).toEqual(['submit', 'lookup'])
        expect(new Set(sim.operations.map((op) => op.invocationId)).size).toBe(1)
        await page
          .getByTestId('script-video-settings')
          .screenshot({ path: resolve(root, '.cache/qa67/workflow.png') })
        await tasks.screenshot({ path: resolve(root, '.cache/qa67/video.png') })
      },
    })
  } finally {
    await runtime.close()
  }
})

const evidence = (file: string) => resolve(root, '.cache/scriptweb9', file + '.png')

async function directRuntime() {
  const runtime = await setupScriptVideoRuntime()
  const sim = runtime.services.modelSimulator
  try {
    seedDirectVideo(sim, runtime.namespace, 'seedance')
    seedDirectVideo(sim, runtime.namespace, 'happywan')
    videoPrice(sim, 'seedance', true)
    await configureWebModelBudget(runtime.services.apiBase, runtime.owner, {
      workspaceId: runtime.workspaceId,
      workbench: 'ic',
      model: 'synthetic-seedance',
      operation: 'video.generate',
      ...videoBudget,
    })
    return runtime
  } catch (error) {
    await runtime.close()
    throw error
  }
}

async function startDraft(page: Page, runtime: ScriptVideoRuntime) {
  await openScriptVideoPage(page, runtime)
  await createCopyFromExample(page, '合成演示 · 竖屏视频')
  await editCopyFields(page, { scriptsText: '竖屏 8 秒\n旁白：早安，今天去看海。' })
  await page.getByTestId('script-video-auto-generate').check()
  return page.getByTestId('script-video-video-profile')
}

async function confirmDirect(page: Page, runtime: ScriptVideoRuntime) {
  const sim = runtime.services.modelSimulator
  const profiles = await startDraft(page, runtime)
  await expect(profiles.locator('option[value=seedance]')).toHaveCount(1)
  await expect(profiles.locator('option[value=happywan]')).toHaveCount(1)
  await expect(profiles.locator('option[value=video-default]')).toHaveCount(0)
  await profiles.selectOption('seedance')
  await page.getByTestId('script-video-quality').selectOption('1080p')
  await expect(page.getByTestId('script-video-copy-detail')).toContainText(
    'synthetic-seedance · 保存后请在生成任务中逐段核价确认',
  )
  await page.getByTestId('script-video-settings').screenshot({ path: evidence('settings') })
  await saveDraft(page, 2)
  const task = page.getByTestId('script-video-task-item')
  await expect(task).toHaveAttribute('data-profile-key', 'seedance')
  await expect(task).toHaveAttribute('data-status', 'pending')
  await task.getByTestId('script-video-quote').click()
  const dialog = page.getByTestId('video-cost-confirm')
  await expect(dialog).toContainText('synthetic-seedance')
  await dialog.screenshot({ path: evidence('quote') })
  await dialog.getByRole('button', { name: '暂不生成' }).click()
  await expect(dialog).toHaveCount(0)
  expect(modelRequests(sim)).toHaveLength(0)
  await task.getByTestId('script-video-quote').click()
  sim.loseNextResponseAfterCommit()
  await dialog.getByRole('button', { name: '确认生成' }).click()
  await expect(task).toHaveAttribute('data-status', 'succeeded', { timeout: 20000 })
  const asset = await task.getByTestId('script-video-task-asset').innerText()
  expect(asset).toContain('av_')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(profiles).toHaveValue('seedance')
  await expect(task.getByTestId('script-video-task-asset')).toHaveText(asset)
  await expect(task.getByTestId('script-video-quote')).toHaveCount(0)
  await page.getByTestId('script-video-tasks').screenshot({ path: evidence('reopen') })
  expect(modelRequests(sim)).toHaveLength(1)
  const quotes = sim.requests.filter((r) => r.path === '/v1/models/cost/quote')
  expect(quotes.length).toBeGreaterThan(0)
  for (const req of [...quotes, ...modelRequests(sim)]) {
    expect(modelSubmitBody(req)).toMatchObject({
      purpose: 'video.generate',
      profileKey: 'seedance',
      expectedModel: { modelId: 'synthetic-seedance' },
      input: { generation: { kind: 'video', aspectRatio: '9:16', resolution: '1080p' } },
    })
  }
}

test('IC-017 仅视频用途可用，按所选档案核价，取消不送单，丢回执刷新不重投', async () => {
  const runtime = await directRuntime()
  try {
    runtime.services.modelSimulator.setProfileEnabled(runtime.namespace, 'video-default', false)
    await runLoggedInFlow({ runtime, email: IC017_EMAIL, run: ({ page }) => confirmDirect(page, runtime) })
  } finally {
    await runtime.close()
  }
})

test('IC-017 两用途分组，确认前撤权拒绝，下架后不替换原任务', async () => {
  const runtime = await directRuntime()
  try {
    const sim = runtime.services.modelSimulator
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page }) => {
        const profiles = await startDraft(page, runtime)
        await expect(profiles.locator('optgroup:has(option[value=video-default])')).toHaveCount(1)
        await expect(profiles.locator('optgroup:has(option[value=seedance])')).toHaveCount(1)
        await expect(profiles.locator('optgroup')).toHaveCount(2)
        await profiles.selectOption('seedance')
        await saveDraft(page, 2)
        await page.getByTestId('script-video-quote').click()
        const dialog = page.getByTestId('video-cost-confirm')
        await expect(dialog).toContainText('synthetic-seedance')
        sim.setAuthorization(runtime.namespace, 'seedance', 'revoked', null)
        await dialog.getByRole('button', { name: '确认生成' }).click()
        await waitActionFailed(page, 'retry-tasks', 'MODEL_AUTHORIZATION_REVOKED')
        await page.getByTestId('script-video-error').screenshot({ path: evidence('revoked') })
        await page.reload({ waitUntil: 'networkidle' })
        await expect(profiles.locator('option:checked')).toContainText('不可用')
        await expect(page.getByTestId('script-video-save-button')).toBeDisabled()
        await expect(page.getByTestId('script-video-task-item')).toHaveAttribute(
          'data-profile-key',
          'seedance',
        )
        await page.getByTestId('script-video-quote').click()
        await waitActionFailed(page, 'retry-tasks', 'MODEL_AUTHORIZATION_REVOKED')
        await expect(dialog).toHaveCount(0)
        expect(modelRequests(sim)).toHaveLength(0)
        expect(sim.operations).toHaveLength(0)
      },
    })
  } finally {
    await runtime.close()
  }
})

test('IC-017 同键跨用途、错用途或非视频能力均不猜选', async () => {
  const runtime = await directRuntime()
  try {
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page }) => {
        await page.route('**/script-videos/model-profiles?purpose=media.generate', async (route) => {
          const response = await route.fetch()
          const body = (await response.json()) as { profiles: Record<string, unknown>[] }
          const legacy = body.profiles[0]!
          body.profiles.push(
            { ...legacy, profileKey: 'seedance' },
            { ...legacy, profileKey: 'still', generation: { kinds: ['image'], resolutions: [] } },
            { ...legacy, profileKey: 'cross', purpose: 'video.generate' },
            { ...legacy, profileKey: 'off', available: false },
          )
          await route.fulfill({ response, json: body })
        })
        const profiles = await startDraft(page, runtime)
        expect(
          await profiles
            .locator('option')
            .evaluateAll((options) =>
              options.map((o) => o.getAttribute('value') ?? '').sort((a, b) => a.localeCompare(b)),
            ),
        ).toEqual(['', 'happywan', 'video-default'])
        await profiles.selectOption('happywan')
        await expect(page.getByTestId('script-video-quality').locator('option[value="1080p"]')).toBeDisabled()
        expect(modelRequests(runtime.services.modelSimulator)).toHaveLength(0)
      },
    })
  } finally {
    await runtime.close()
  }
})

test('IC-017 保存后视频配置换版，不能用旧档案文案确认新报价', async () => {
  const runtime = await directRuntime()
  try {
    const sim = runtime.services.modelSimulator
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page }) => {
        const profiles = await startDraft(page, runtime)
        await profiles.selectOption('seedance')
        await saveDraft(page, 2)
        sim.publish(runtime.namespace, 'seedance', { displayName: '新发布的视频档案' })
        await page.getByTestId('script-video-quote').click()
        await expect(page.getByTestId('script-video-error')).toContainText('配置已更新')
        await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
        expect(modelRequests(sim)).toHaveLength(0)
      },
    })
  } finally {
    await runtime.close()
  }
})

test('IC-017 旧媒体单确认响应丢失，重复点击只读原任务，不按草稿换模型', async () => {
  const runtime = await directRuntime()
  try {
    const sim = runtime.services.modelSimulator
    await runLoggedInFlow({
      runtime,
      email: IC017_EMAIL,
      run: async ({ page }) => {
        const profiles = await startDraft(page, runtime)
        await profiles.selectOption('video-default')
        await saveDraft(page, 2)
        await profiles.selectOption('seedance')
        const quote = page.getByTestId('script-video-quote')
        await quote.click()
        const dialog = page.getByTestId('video-cost-confirm')
        await expect(dialog).toContainText('vendor-l-video-v1')
        await page.route(
          '**/script-videos/*/tasks/retry',
          async (route) => {
            const response = await route.fetch()
            expect(response.status()).toBe(200)
            await route.abort('failed')
          },
          { times: 1 },
        )
        await dialog.getByRole('button', { name: '知悉风险，继续生成' }).click()
        await waitActionFailed(page, 'retry-tasks')
        sim.setProfileEnabled(runtime.namespace, 'video-default', false)
        const before = sim.requests.length
        await quote.evaluate((button) => {
          if (!(button instanceof HTMLButtonElement)) throw new Error('缺少核价按钮')
          button.click()
          button.click()
        })
        await expect(page.getByTestId('script-video-task-item')).toHaveAttribute('data-status', 'succeeded')
        await expect(dialog).toHaveCount(0)
        await expect(page.getByTestId('script-video-task-asset')).toContainText('vendor-l-video-v1')
        expect(sim.requests.slice(before).filter((r) => r.path === '/v1/models/cost/quote')).toHaveLength(0)
        expect(modelRequests(sim).map(modelSubmitBody)).toMatchObject([
          { purpose: 'media.generate', profileKey: 'video-default' },
        ])
      },
    })
  } finally {
    await runtime.close()
  }
})
