import { expect, test, type Page } from '@playwright/test'
import { serializeVideoTasks, videoAccountTasksKey } from '../lib/video-generation-tasks.ts'
import { fillFullReferenceForm } from './support/ic-008-video-archive-flow.mts'
import { removeMember } from './support/permissions-web-api.mts'
import {
  blockLocal,
  gotoVideoPage,
  modelSubmitRequests,
  setupVideoRuntime,
} from './support/ic-008-video-runtime.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { screenSizes } from './support/ui-ux-block-sizes.mts'
import { deferred, succeededTask } from './ui-project-video-foundation-fixtures.spec.mts'

async function inspect(page: Page, writer: boolean) {
  await page.addStyleTag({ content: 'body { font-family: "Missing QA", sans-serif }' })
  for await (const { width, colorScheme } of screenSizes(page)) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: test.info().outputPath((writer ? 'edit-' : 'history-') + width + '-' + colorScheme + '.png'),
      animations: 'disabled',
    })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (writer) {
      await expect.soft(page.getByRole('combobox', { name: '从项目素材添加' })).toBeInViewport()
      await expect.soft(page.getByTestId('video-submit')).toBeInViewport({ ratio: 1, timeout: 500 })
      await expect.soft(page.getByText(/确认费用后才提交/)).toBeInViewport({ timeout: 500 })
    } else {
      await expect(page.getByTestId('video-result-play')).toBeInViewport()
      if (width === 1440) {
        const selector = await page.getByTestId('video-model-select').boundingBox()
        expect.soft(selector?.width).toBeGreaterThanOrEqual(300)
      }
    }
  }
}

function recordTraffic(page: Page) {
  const traffic: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (request.resourceType() === 'media') traffic.push('MEDIA ' + path)
    else if (path.includes('/api/')) traffic.push(request.method() + ' ' + path)
  })
  return traffic
}

for (const writer of [true, false]) {
  test(
    writer ? '视频四项参考仍可首屏核价并返回编辑' : '只读视频历史优先，参数可辨，未播放零媒体读取',
    async ({ page }) => {
      const runtime = await setupVideoRuntime()
      try {
        await blockLocal(page, runtime)
        const account = writer ? runtime.owner : runtime.viewer
        await loginBrowserAccount(
          page,
          runtime.services.webBase,
          writer ? runtime.ownerEmail : runtime.viewerEmail,
        )
        const key = videoAccountTasksKey(account.userId, runtime.workspaceId, 'ic', runtime.projectId)
        await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
          key,
          serializeVideoTasks([succeededTask()]),
        ] as const)
        const traffic = recordTraffic(page)
        await gotoVideoPage(page, runtime, writer)
        await expect(page.getByTestId('video-result-play')).toBeVisible()
        expect(traffic.filter((path) => path.endsWith('/models/capabilities'))).toHaveLength(1)
        expect(traffic.filter((path) => path.endsWith('/assets'))).toHaveLength(1)
        expect(traffic.filter((path) => path.endsWith('/video/orders'))).toHaveLength(writer ? 1 : 0)
        expect(
          traffic.filter((path) => path.includes('/read-grants') || /^(POST|MEDIA) /.test(path)),
        ).toEqual([])
        await expect(page.locator('video')).toHaveCount(0)
        const initial = traffic.slice()
        const prompt = '合成海面远景 CameraTrack'.repeat(12)
        if (writer) await fillFullReferenceForm(page, prompt)
        await inspect(page, writer)
        if (writer) {
          const current = page.getByRole('link', { name: /查看成片/ })
          await expect(current).toBeInViewport({ timeout: 1000 })
          await current.press('Enter')
          await page.keyboard.press('Tab')
          await expect(page.getByTestId('video-result-play')).toBeFocused()
          await page.screenshot({ path: test.info().outputPath('current.png') })
          await page.getByRole('link', { name: '查看任务' }).press('Enter')
          await expect(page.getByTestId('video-result-play')).toBeInViewport()
          await page.getByRole('link', { name: '返回编辑' }).press('Enter', { timeout: 2000 })
          await expect(page.getByTestId('video-param-prompt')).toHaveValue(prompt)
          await expect(page.getByTestId('video-param-prompt')).toBeInViewport()
        } else {
          const toggle = page.getByRole('button', { name: '查看模型与参数' })
          await toggle.press('Enter')
          await expect(page.getByTestId('video-model-select')).toBeDisabled()
          await page.keyboard.press('Escape')
          await expect(toggle).toBeFocused()
        }
        expect(traffic).toEqual(initial)
        expect(runtime.services.blocked).toEqual([])
      } finally {
        await runtime.close()
      }
    },
  )
}

async function captureState(page: Page, name: string) {
  for await (const { width, colorScheme } of screenSizes(page)) {
    await page.screenshot({
      path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
      animations: 'disabled',
    })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
}

test('只读视频加载失败可重试，撤权立即卸载，再进无权', async ({ page }) => {
  const runtime = await setupVideoRuntime()
  const gate = deferred()
  try {
    await blockLocal(page, runtime)
    await loginBrowserAccount(page, runtime.services.webBase, runtime.viewerEmail)
    const writes = modelSubmitRequests(page)
    await page.route(
      '**/models/capabilities?*',
      async (route) => {
        await gate.promise
        await route.fulfill({ status: 503, json: { message: '暂不可用' } })
      },
      { times: 1 },
    )
    await page.goto(
      runtime.services.webBase +
        '/workbench/ic/projects/' +
        runtime.projectId +
        '/video?workspaceId=' +
        runtime.workspaceId,
    )
    await expect(page.getByTestId('video-loading')).toBeVisible()
    await captureState(page, 'loading')
    gate.resolve()
    const retry = page.getByTestId('video-load-retry')
    await expect(retry).toBeVisible()
    await captureState(page, 'failed')
    await retry.press('Enter')
    await expect(page.getByTestId('video-readonly-note')).toBeVisible()
    await expect(page.getByTestId('video-task-empty')).toBeVisible()
    await captureState(page, 'empty')
    await removeMember(
      runtime.services.apiBase,
      runtime.owner.cookie,
      runtime.workspaceId,
      runtime.viewer.userId,
    )
    const revoked = page.waitForResponse('**/workbenches/ic/projects', { timeout: 10000 })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    expect((await revoked).status()).toBe(403)
    await expect(page.getByText(/账号或项目权限已变化/)).toBeVisible()
    await expect(page.getByTestId('video-workspace')).toHaveCount(0)
    await captureState(page, 'revoked')
    await page.reload()
    await expect(page.getByTestId('video-denied')).toBeVisible()
    await captureState(page, 'denied')
    expect(writes).toEqual([])
    expect(runtime.services.blocked).toEqual([])
  } finally {
    gate.resolve()
    await runtime.close()
  }
})
