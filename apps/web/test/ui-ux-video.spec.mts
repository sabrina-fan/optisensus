import { screenSizes } from './support/ui-ux-block-sizes.mts'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { fillPrompt, selectModel } from './support/ic-008-video-flow.mts'
import { submitInvocationsOf } from './support/ic-008-video-runtime.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { price, profileKey, project, startPricing } from './support/mp-video-price-project.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'

let services: Awaited<ReturnType<typeof startPricing>>
test.beforeAll(async () => {
  services = await startPricing()
})
test.afterAll(async () => {
  if (!services) return
  await services.close()
  expect(services.blocked).toEqual([])
})

async function snapshot(page: Page, name: string, fullPage = false) {
  if (fullPage) await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: test.info().outputPath(name + '.png'), fullPage, animations: 'disabled' })
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

async function verifyRisk(page: Page, wb: string) {
  const submit = page.getByTestId('video-submit')
  const dialog = page.getByRole('dialog', { name: '确认视频费用' })
  const risk = '费用未知，实扣可能超出预算'
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['light', 'dark'] as const) {
      const key = wb + '-' + width + '-' + colorScheme
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await snapshot(page, key, true)
      await submit.press('Enter')
      await expect(dialog).toContainText(risk)
      await expect(dialog).toContainText('取消也可能产生费用')
      await expect(dialog.getByText('暂不生成')).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(dialog.getByText('知悉风险，继续生成')).toBeFocused()
      await expect(dialog).toBeInViewport({ ratio: 1 })
      const warning = dialog.getByText(risk, { exact: true })
      await expect(warning).toBeInViewport({ ratio: 1 })
      expect(
        await warning.evaluate((el) => {
          const box = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        }),
      ).toBe(true)
      if (colorScheme === 'dark') await expect(dialog).toHaveCSS('animation-name', 'none')
      await snapshot(page, key + '-risk')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(submit).toBeEnabled()
      await expect(submit).toBeFocused()
    }
  }
}

for (const wb of ['ic', 'cy'] as const) {
  test('UI-UX-ALL 视频创作 ' + wb + ' 费用确认、键盘返回与重开', async ({ page }) => {
    const target = await project(services, wb, 'ux')
    await target.fund()
    await blockExternal(page, services.webBase, services.blocked, [services.assets.url])
    await loginBrowserAccount(page, services.webBase, target.email)
    await page.route(
      services.webBase + '/api/workbench/**/models/capabilities?*',
      (route) => route.fulfill({ status: 503, json: { message: '视频模型暂不可用' } }),
      { times: 1 },
    )
    await page.goto(target.url)
    await expect(page.getByTestId('video-load-error')).toBeVisible()
    await expect(page.getByTestId('video-no-models')).toHaveCount(0)
    await snapshot(page, wb + '-load-error', true)
    await page.getByTestId('video-load-retry').press('Enter')
    await selectModel(page, profileKey)
    await page.getByTestId('video-resolution').selectOption('720p')
    await fillPrompt(page, '沙丘上的旅人迎着晨光向前走，镜头从远景缓缓推近。')
    const start = services.modelSimulator.operations.length
    const submit = page.getByTestId('video-submit')
    const dialog = page.getByRole('dialog', { name: '确认视频费用' })
    const risk = '费用未知，实扣可能超出预算'
    price('unknown', null)
    const info = page.getByTestId('video-model-info')
    await info.locator('summary').press('Enter')
    await expect(info).toHaveJSProperty('open', true)
    await page.keyboard.press('Enter')
    await expect(info).toHaveJSProperty('open', false)
    await verifyRisk(page, wb)
    expect(submitInvocationsOf(services.modelSimulator, start)).toHaveLength(0)
    price('admin', '0.200000')
    await submit.click()
    await expect(dialog).toContainText('管理员估价 ¥0.20')
    await snapshot(page, wb + '-estimate')
    await dialog.getByText('暂不生成').click()
    price('unknown', null)
    await submit.click()
    await dialog.getByText('知悉风险，继续生成').click()
    const bill = page.locator('article').filter({ hasText: 'price-unknown-null' })
    await expect(bill).toContainText(risk)
    await page.reload()
    await expect(bill).toContainText(risk)
    await snapshot(page, wb + '-reopen', true)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: '查看任务' }).press('Enter')
    await expect(page.getByTestId('video-task-panel')).toBeInViewport()
    await expect(bill).toBeVisible()
    await snapshot(page, wb + '-mobile-order', true)
    await verifyCopy(page, bill)
    await snapshot(page, wb + '-copy', true)
    expect(submitInvocationsOf(services.modelSimulator, start)).toHaveLength(1)
  })
}

async function verifyCopy(page: Page, bill: Locator) {
  await page.evaluate(() => {
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          copied = value
        },
        readText: async () => copied,
      },
    })
  })
  const number = bill.locator('code')
  await expect(number).toBeHidden()
  await bill.getByText('账单详情', { exact: true }).press('Enter', { timeout: 3000 })
  await expect(number).toBeVisible()
  await bill.getByRole('button', { name: '复制账单编号' }).click()
  await expect(bill.getByRole('status')).toHaveText('已复制')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await number.innerText())
}

test('账单在窄屏与字体回退时保留长编号，费用标签与金额同一行', async ({ page }) => {
  const target = await project(services, 'ic', 'numbers')
  await blockExternal(page, services.webBase, services.blocked, [services.assets.url])
  await loginBrowserAccount(page, services.webBase, target.email)
  const taskId = 'task-' + '9'.repeat(100)
  const model = '镜头修复 Video 2.1 ' + 'WideName'.repeat(14)
  const fee = {
    source: 'admin',
    estimate: 1234567890,
    gross: 803456789,
    refunded: 12000000,
    net: 791456789,
    priceVersion: 'synthetic-only',
    review: null,
  }
  await page.route('**/models/generate/video/orders', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        orders: [{ taskId, model, state: 'succeeded', idempotencyKey: 'synthetic', fee }],
      },
    }),
  )
  await page.goto(target.url)
  const row = page.locator('article').filter({ hasText: taskId })
  await expect(row).toContainText(model + ' · 已完成')
  await expect(row.locator('code')).toBeHidden()
  await row.locator('summary').press('Enter')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
    })
    document.documentElement.style.setProperty('--os-font-sans', '"Missing Synthetic Face", sans-serif')
  })
  await row.getByRole('button', { name: '复制账单编号' }).press('Enter')
  await expect(row.getByRole('status')).toContainText('手动')
  await expect(row.locator('code')).toHaveText(taskId)
  await checkAmounts(page, row)
  expect(services.blocked).toEqual([])
})

async function checkAmounts(page: Page, row: Locator) {
  const phrases = ['管理员估价 ¥1234.56789', '实扣 ¥803.456789', '累计退款 ¥12.00', '净额 ¥791.456789']
  const line = row.locator('p')
  await expect(line).toHaveText(phrases.join(' · '))
  for await (const { width, colorScheme } of screenSizes(page)) {
    await row.screenshot({ path: test.info().outputPath('bill-' + width + '-' + colorScheme + '.png') })
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect
      .soft(
        await line.evaluate((element, items) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
          const split: string[] = []
          while (walker.nextNode()) {
            const node = walker.currentNode
            for (const item of items) {
              const start = node.textContent?.indexOf(item) ?? -1
              if (start < 0) continue
              const range = new Range()
              range.setStart(node, start)
              range.setEnd(node, start + item.length)
              if (range.getBoundingClientRect().height > 25) split.push(item)
            }
          }
          return split
        }, phrases),
      )
      .toEqual([])
  }
}

async function seedLocalOrders(
  page: Page,
  targetUrl: string,
  tasks: ReturnType<typeof jimengFixture>['tasks'],
) {
  const url = new URL(targetUrl)
  const identity = await page.request.get(services.webBase + '/api/workbench')
  expect(identity.ok()).toBe(true)
  const { user } = (await identity.json()) as { user: { id: string } }
  const key = videoAccountTasksKey(
    user.id,
    url.searchParams.get('workspaceId')!,
    'ic',
    url.pathname.split('/').at(-2)!,
  )
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [key, serializeVideoTasks(tasks)])
}

test('OPT-JIMENG 单机通道展示登录和未知回执，只允许查原单', async ({ page }) => {
  const { profile, tasks } = jimengFixture()
  let phase = 'login'
  await page.route('**/models/generate/video/orders', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        orders: [
          {
            taskId: 'synthetic',
            model: profile.modelId,
            idempotencyKey: 'local-pending',
            invocationId: 'inv_pending',
            invocationStatus: phase === 'login' ? 'pending' : phase,
            ...(phase === 'login' ? { statusReason: 'JIMENG_NEED_LOGIN' } : {}),
            cancellable: false,
            fee: {
              source: 'unknown',
              priceVersion: 'local',
              estimate: null,
              gross: null,
              refunded: 0,
              net: null,
              review: null,
            },
          },
        ],
      },
    }),
  )
  const target = await project(services, 'ic', 'jimeng')
  await blockExternal(page, services.webBase, services.blocked, [services.assets.url])
  await loginBrowserAccount(page, services.webBase, target.email)
  await page.route(services.webBase + '/api/workbench/**/models/capabilities?*', (route) =>
    route.fulfill({ json: { status: 'ok', profiles: [profile] } }),
  )
  await seedLocalOrders(page, target.url, tasks)
  await page.setViewportSize({ width: 1440, height: 1080 })
  await page.goto(target.url)
  await expect(page.getByText(/单机通道，非高可用.*不可取消/u)).toBeVisible()
  await expect(page.getByTestId('video-task-status')).toHaveText(['待人工确认', '等待登录'])
  await expect(page.getByTestId('video-task-panel')).toContainText('人工确认')
  await expect(page.getByTestId('video-task-panel')).toContainText('等待本机重新登录')
  await expect(page.getByTestId('video-task-retry')).toHaveCount(0)
  await expect(page.getByTestId('video-submit')).toBeDisabled()
  await expect(page.getByText('本机即梦通道不支持撤销，提交后不可取消。')).toBeVisible()
  await expect(page.getByRole('button', { name: '取消生成' })).toHaveCount(0)
  const billRow = page.locator('article').filter({ hasText: '本机即梦通道不支持撤销' })
  await expect(billRow.locator('strong')).toContainText('等待登录')
  await page.screenshot({ path: '../../.cache/jimeng.png', fullPage: true })
  phase = 'running'
  await page.getByText('刷新账单').click()
  await expect(billRow.locator('strong')).toContainText('生成中')
  phase = 'unknown'
  await page.getByText('刷新账单').click()
  await expect(billRow).toContainText('需人工确认')
})

import { fullCapabilities, invocation, submitResult } from './support/video-generation-fixtures.mts'
import {
  createSubmittingTask,
  applyVideoSubmitResult,
  serializeVideoTasks,
  videoAccountTasksKey,
} from '../lib/video-generation-tasks.ts'
const localProfile = {
  ...fullCapabilities({
    displayName: '即梦 2.0 Mini',
    provider: 'jimeng',
    modelId: 'seedance2.0mini',
    capabilities: ['media.generate'],
    parameters: {
      prompt: { type: 'string', required: false },
      durationSec: { type: 'integer', required: false, min: 4, max: 15, default: 6 },
    },
  }),
  generation: {
    kinds: ['video'],
    referenceRoles: [],
    maxCount: 1,
    maxReferences: 0,
    workflows: [],
    resolutions: ['720p'],
    aspectRatios: ['9:16'],
    modes: ['text2video'],
  },
}
function jimengFixture() {
  const profile = localProfile
  const now = '2026-12-28T12:00:00.000Z'
  const tasks = ['unknown', 'pending'].map((status) => {
    const task = createSubmittingTask({
      profileDisplayName: profile.displayName,
      now,
      request: {
        purpose: 'media.generate',
        kind: 'video',
        profileKey: profile.profileKey,
        idempotencyKey: 'local-' + status,
        parameters: { prompt: '合成山景', durationSec: 6 },
        aspectRatio: '9:16',
        resolution: '720p',
        references: [],
        count: 1,
      },
    })
    return applyVideoSubmitResult(
      task,
      submitResult({
        generation: null,
        registered: [],
        invocation: invocation({
          provider: 'jimeng',
          invocationId: 'inv_' + status,
          modelId: profile.modelId,
          status,
          usage: null,
          completedAt: null,
          error: status === 'pending' ? { code: 'JIMENG_NEED_LOGIN', retryable: false } : null,
        }),
      }),
      now,
    )
  })
  return { profile, tasks }
}

import { checkLostLocal } from './support/jimeng-lost.mts'
test('OPT-JIMENG B1 丢回执刷新换模只允许恢复原单', async ({ page }) => checkLostLocal(page, services))
