import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { login } from './support/qa-ica-browser.mts'
import { root } from './support/identity-fixtures.mts'
import { setupVideoRuntime, submitInvocationsOf } from './support/ic-008-video-runtime.mts'
import { createVideoScene, seedControls, openVideo, videoCanvas } from './support/ic-video-draft.mts'
test.use({ actionTimeout: 10000, viewport: { width: 1440, height: 1000 } })
test('IC-VIDEO-SHOTS 逐镜增删、拖动、重开与实收时长', async ({ page }) => {
  const runtime = await setupVideoRuntime({ TC_PLATFORM_MP005_VERSION: '0.9.0' })
  try {
    const sim = runtime.services.modelSimulator
    seedControls(runtime, {
      shots: {
        maxCount: 3,
        minDurationSec: 1,
        maxDurationSec: 5,
        maxTotalDurationSec: 8,
        modes: ['text2video'],
      },
    })
    const scene = await createVideoScene(runtime)
    await openVideo(page, runtime, 'shots', scene.id)
    await expect(page.locator('output')).toContainText('画布版本')
    for (const name of ['远景', '特写', '废镜']) {
      await page.getByText('添加镜头').click()
      await page.getByRole('textbox').last().fill(name)
    }
    await page.getByText('删除').last().click()
    await page.getByRole('spinbutton').last().fill('3')
    const rows = page.locator('section div')
    await rows.last().dragTo(rows.first())
    await page.getByText('保存分镜').click()
    await expect(page.locator('output')).toContainText('画布版本 3')
    await page.reload()
    await expect(page.getByRole('textbox').first()).toHaveValue('特写')
    await page.locator('main').screenshot({ path: resolve(root, '.cache/config/shots-html.png') })
    await page.getByText('按分镜生成').click()
    await page.getByRole('button', { name: '确认生成', exact: true }).click()
    await expect(page.locator('output')).toHaveText('succeeded')
    expect(submitInvocationsOf(sim)).toHaveLength(1)
    expect(sim.requests.findLast((r) => r.path.endsWith('/invocations'))?.body).toMatchObject({
      contractVersion: '0.9.0',
      input: {
        generation: {
          shots: [
            { prompt: '特写', durationSec: 3 },
            { prompt: '远景', durationSec: 2 },
          ],
        },
      },
      parameters: { durationSec: 5 },
    })
    await rejectLimits(runtime)
    await editShots(page, runtime, scene)
    await switchDuringLookup(page, runtime)
  } finally {
    await runtime.close()
  }
})

type Runtime = Awaited<ReturnType<typeof setupVideoRuntime>>
async function rejectLimits(runtime: Runtime) {
  const {
    services: { apiBase, modelSimulator: sim },
    owner,
    workspaceId,
    projectId,
  } = runtime
  const url = `${apiBase}/v1/workbench/workspaces/${workspaceId}/workbenches/ic/projects/${projectId}/models/generate/video/quote`
  const shot = { prompt: '近景', durationSec: 3 }
  const post = (shots: (typeof shot)[], durationSec: number) =>
    fetch(url, {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'video',
        purpose: 'media.generate',
        profileKey: 'video-test',
        expectedModel: { modelId: 'vendor-l-video-ic-v1', configVersion: 1 },
        parameters: { prompt: '合成', durationSec },
        resolution: '1080p',
        idempotencyKey: 'bad-shot',
        shots,
      }),
    })
  const quotes = () => sim.requests.filter((r) => r.path.endsWith('/cost/quote')).length
  const before = quotes()
  expect((await post([shot, shot, shot, shot], 12)).status).toBe(422)
  expect((await post([{ ...shot, durationSec: 6 }], 6)).status).toBe(422)
  expect((await post([shot, shot, shot], 9)).status).toBe(422)
  expect((await post([shot], 2)).status).toBe(422)
  expect(quotes()).toBe(before)
}
async function editShots(
  page: import('@playwright/test').Page,
  runtime: Runtime,
  scene: Awaited<ReturnType<typeof createVideoScene>>,
) {
  const open = await videoCanvas(page, runtime, Promise.resolve(scene))
  const panel = await open()
  const editor = panel.locator('details').filter({ hasText: '分镜编排' })
  await editor.locator('summary').click()
  const rows = editor.locator('fieldset')
  await expect(rows.first().getByRole('textbox')).toHaveValue('特写')
  await editor.getByText('添加镜头').click()
  await rows.last().getByRole('textbox').fill('船尾')
  await rows.last().getByRole('spinbutton').fill('6')
  await expect(editor).toContainText('第 3 镜时长超限')
  await rows.last().getByRole('spinbutton').fill('4')
  await expect(editor).toContainText('总时长超过')
  await expect(editor.getByText('保存分镜')).toBeDisabled()
  await rows.first().getByText('删除').click()
  await rows.last().dragTo(rows.first())
  await expect(rows.first().getByRole('textbox')).toHaveValue('船尾')
  await editor.getByText('保存分镜').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v4')
  await page.reload()
  await open()
  await editor.locator('summary').click()
  await expect(rows.first().getByRole('spinbutton')).toHaveValue('4')
  await editor.screenshot({ path: resolve(root, '.cache/config/shots-react.png') })
  await panel.getByRole('button', { name: '提交生成' }).click()
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v5')
  await expect(panel).toContainText('succeeded')
  const sim = runtime.services.modelSimulator
  expect(submitInvocationsOf(sim)).toHaveLength(2)
  expect(sim.requests.findLast((r) => r.path.endsWith('/invocations'))?.body).toMatchObject({
    input: {
      generation: {
        shots: [
          { prompt: '船尾', durationSec: 4 },
          { prompt: '远景', durationSec: 2 },
        ],
      },
    },
    parameters: { durationSec: 6 },
  })
}

async function switchDuringLookup(page: import('@playwright/test').Page, runtime: Runtime) {
  const panel = page.getByTestId('canvas-node-generation')
  const path = '**/models/generate/video/collect'
  await page.route(
    path,
    async (route) => {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      await page.context().clearCookies()
      await login(page, runtime.services.webBase, runtime.viewer.cookie)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(page.getByText('账号或画布权限已变化。', { exact: false })).toBeVisible()
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const late = page.waitForResponse(path, { timeout: 15000 })
  const task = panel.getByRole('group', { name: '当前节点生成任务' })
  await task.getByRole('button', { name: '查询原单', exact: true }).click()
  await late
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('船尾', { exact: false })).toHaveCount(0)
  expect(submitInvocationsOf(runtime.services.modelSimulator)).toHaveLength(2)
}
