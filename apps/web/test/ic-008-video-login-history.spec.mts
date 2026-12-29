import { removeMember } from './support/permissions-web-api.mts'
import { createHash } from 'node:crypto'
import { SESSION_COOKIE_NAME } from '../lib/api-base.ts'
import { serializeVideoTasks, videoTasksStorageKey } from '../lib/video-generation-tasks.ts'
import { recoveringTask, succeededTask } from './ui-project-video-foundation-fixtures.spec.mts'

import { expect, test, type Page } from '@playwright/test'
import { addReference, fillPrompt, loginOwner, selectModel } from './support/ic-008-video-flow.mts'
import {
  blockLocal,
  modelSubmitRequests,
  IC008_ASSETS,
  IC008_MODELS,
  IC008_OWNER_EMAIL,
  IC008_VIEWER_EMAIL,
  gotoVideoPage,
  projectAssetCount,
  setupVideoRuntime,
  type VideoRuntime,
} from './support/ic-008-video-runtime.mts'
import {
  expectLostReceiptState,
  interceptLostReceipt,
  recoverLostReceipt,
} from './support/ic-008-video-recovery-flow.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'

let runtime: VideoRuntime
test.beforeAll(async () => {
  runtime = await setupVideoRuntime()
})
test.afterAll(async () => {
  if (!runtime) return
  await runtime.close()
  expect(runtime.services.blocked).toEqual([])
})

async function switchLogin(page: Page, email: string) {
  const { webBase } = runtime.services
  const signedOut = page.waitForResponse('**/api/auth/sign-out')
  await page.getByRole('button', { name: '退出登录' }).click()
  expect((await signedOut).ok()).toBe(true)
  await expect(page).toHaveURL(webBase + '/login')
  await loginBrowserAccount(page, webBase, email)
  await gotoVideoPage(page, runtime, email === IC008_OWNER_EMAIL)
}

async function capture(page: Page, stage: string) {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 820, height: 960 },
    { width: 1440, height: 960 },
  ]) {
    const { width } = viewport
    await page.setViewportSize(viewport)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({
        path: test.info().outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        fullPage: true,
        animations: 'disabled',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  }
}

test('IC-008 同号重新登录可恢复丢失回执，切换同项目只读账号不显示原任务', async ({ page }) => {
  test.setTimeout(120000)
  await loginOwner(page, runtime)
  const simulator = runtime.services.modelSimulator
  const before = {
    operationsBefore: simulator.operations.length,
    requestsBefore: simulator.requests.length,
    assetsBefore: await projectAssetCount(runtime),
  }
  const posts: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'POST' && path.includes('/models/generate'))
      posts.push(path.split('/models/generate')[1]!)
  })
  const captured: Record<string, unknown>[] = []
  await interceptLostReceipt(page, captured)
  await selectModel(page, IC008_MODELS.full)
  await fillPrompt(page, '合成海岸晨光')
  await page.getByTestId('video-aspect-ratio').selectOption('9:16')
  await addReference(page, 0, 'first_frame', IC008_ASSETS.grid.assetId)
  await page.getByTestId('video-submit').click()
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  const expected = await expectLostReceiptState({ page, runtime, captured, simulator, before })
  await switchLogin(page, IC008_OWNER_EMAIL)
  await capture(page, 'login')
  await expect(expected.task).toHaveAttribute('data-idempotency-key', expected.idempotencyKey)
  await expect(expected.task).toHaveAttribute('data-status', 'recovering')
  await switchLogin(page, IC008_VIEWER_EMAIL)
  await expect(page.getByTestId('video-task-item')).toHaveCount(0)
  await expect(page.getByTestId('video-task-recover')).toHaveCount(0)
  await switchLogin(page, IC008_OWNER_EMAIL)
  await expect(expected.task).toHaveAttribute('data-idempotency-key', expected.idempotencyKey)
  await recoverLostReceipt({ page, runtime, simulator, before, expected })
  console.log('生成请求', posts)
  expect(posts).toEqual(['/preflight', '/video/quote', '', '/video/recover'])
})

test('无主旧任务不认领，当前会话匹配后复制并保留原件，重登仍可见', async ({ page }) => {
  await loginOwner(page, runtime)
  const key = videoTasksStorageKey(runtime.workspaceId, runtime.projectId)
  const value = serializeVideoTasks([recoveringTask()])
  const scope = await currentLegacyScope(page)
  await page.evaluate(
    ({ key, value, other }) => {
      localStorage.removeItem(key + ':owner')
      localStorage.setItem(key, value)
      localStorage.setItem(key + ':scope:foreign', other)
    },
    { key, value, other: serializeVideoTasks([succeededTask()]) },
  )
  await gotoVideoPage(page, runtime)
  const tasks = page.getByTestId('video-task-item')
  await expect(tasks).toHaveCount(0)
  expect(await page.evaluate((k) => localStorage.getItem(k + ':owner'), key)).toBeNull()
  await page.evaluate(({ key, scope }) => localStorage.setItem(key + ':owner', scope), { key, scope })
  await gotoVideoPage(page, runtime)
  await expect(tasks).toHaveCount(1)
  await expect(tasks).toHaveAttribute('data-idempotency-key', 'vid-foundation-recover')
  await switchLogin(page, IC008_OWNER_EMAIL)
  await expect(tasks).toHaveAttribute('data-idempotency-key', 'vid-foundation-recover')
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(value)
})

async function currentLegacyScope(page: Page) {
  const { webBase } = runtime.services
  const cookie = (await page.context().cookies(webBase)).find((item) => item.name === SESSION_COOKIE_NAME)!
  return createHash('sha256')
    .update('optisensus.video.tasks.v1:' + cookie.name + '=' + decodeURIComponent(cookie.value))
    .digest('hex')
}

test('已核实的会话分桶优先于其他账号，撤权唤醒立即隔离，原件不改写', async ({ page }) => {
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, runtime.services.webBase, IC008_VIEWER_EMAIL)
  const key = videoTasksStorageKey(runtime.workspaceId, runtime.projectId)
  const scoped = key + ':scope:' + (await currentLegacyScope(page))
  const raw = serializeVideoTasks([recoveringTask()])
  await page.evaluate(
    ({ key, scoped, raw, foreign }) => {
      localStorage.setItem(key + ':owner', 'foreign')
      localStorage.setItem(key, foreign)
      localStorage.setItem(scoped, raw)
    },
    { key, scoped, raw, foreign: serializeVideoTasks([succeededTask()]) },
  )
  const writes = modelSubmitRequests(page)
  await gotoVideoPage(page, runtime, false)
  const task = page.getByTestId('video-task-item')
  await expect(task).toHaveAttribute('data-idempotency-key', 'vid-foundation-recover')
  const endpoint = '**/workbenches/ic/projects'
  const check = page.waitForResponse(endpoint, { timeout: 10000 })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect((await check).status()).toBe(200)
  await expect(task).toBeVisible()
  await removeMember(
    runtime.services.apiBase,
    runtime.owner.cookie,
    runtime.workspaceId,
    runtime.viewer.userId,
  )
  const revoked = page.waitForResponse(endpoint, { timeout: 10000 })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect((await revoked).status()).toBe(403)
  await expect(
    page.getByRole('alert').filter({ has: page.getByRole('link', { name: '返回工作空间总览' }) }),
  ).toHaveText('账号或项目权限已变化，请重新进入项目。 返回工作空间总览')
  await expect(task).toHaveCount(0)
  expect(await page.evaluate((k) => localStorage.getItem(k), scoped)).toBe(raw)
  expect(writes).toEqual([])
})
