import { test, expect, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import {
  deferred,
  prepareHarness,
  quotePayload,
  type Traffic,
} from './ui-project-video-foundation-fixtures.spec.mts'
import {
  openVideo,
  setScope,
  setupHarness,
  storedTasks,
} from './ui-project-video-foundation-harness.spec.mts'

test.beforeAll(() => prepareHarness())

async function openProject(page: Page, quote: () => unknown = quotePayload) {
  const traffic = await setupHarness(page, { quote })
  await openVideo(page)
  await page.getByTestId('video-param-prompt').fill('山谷晨光')
  await page.getByTestId('video-submit').click()
  return traffic
}

async function expectNoDispatch(page: Page, traffic: Traffic, attempts = 1) {
  expect(traffic.preflights).toHaveLength(attempts)
  expect(traffic.quotes).toHaveLength(attempts)
  expect(traffic.submits).toEqual([])
  expect(traffic.recovers).toEqual([])
  expect(traffic.readGrants).toEqual([])
  expect(traffic.blocked).toEqual([])
  expect(await storedTasks(page, 'ws-a', 'p-a')).toEqual([])
}

async function loadConfirmation(page: Page) {
  const entry = fileURLToPath(new URL('../lib/video-price.ts', import.meta.url))
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry, formats: ['iife'], name: 'videoPrice' } },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw Error('费用确认夹具构建失败')
  await page.addScriptTag({ content: bundle.output[0].code })
}

test('双开时撤权只关闭项目自己的费用确认，另一入口仍可独立确认', async ({ page }) => {
  const traffic = await openProject(page)
  const dialogs = page.getByTestId('video-cost-confirm')
  await expect(dialogs).toBeVisible()
  await loadConfirmation(page)
  await page.evaluate(
    (quote) => {
      const api = (window as unknown as { videoPrice: typeof import('../lib/video-price.ts') }).videoPrice
      const project = document.querySelector('dialog[open]')!
      const result = document.createElement('output')
      result.id = 'other-result'
      document.body.append(result)
      void api.confirmVideo(api.parseVideoQuote(quote), '脚本视频').then(
        (token) => {
          result.textContent = token
        },
        () => {
          result.textContent = '已取消'
        },
      )
      // DOM 顺序与模态栈顺序独立，移动节点时保留打开状态。
      document.body.moveBefore(document.querySelector('dialog[open]:last-child')!, project)
    },
    { ...quotePayload().quote, confirmation: 'c'.repeat(64) },
  )
  await expect(dialogs).toHaveCount(2)
  const other = dialogs.filter({ hasText: '脚本视频' })
  const submit = other.getByRole('button', { name: '确认生成', exact: true })
  await submit.focus()
  await page.screenshot({ path: test.info().outputPath('both.png') })
  await setScope(page, { canWrite: false })
  await expect(page.getByTestId('video-readonly-note')).toBeVisible()
  await expect(other).toBeVisible()
  await expect(dialogs).toHaveCount(1)
  await expect(submit).toBeFocused()
  await page.screenshot({ path: test.info().outputPath('remaining.png') })
  await submit.press('Enter')
  await expect(page.locator('#other-result')).toHaveText('c'.repeat(64))
  await expect(dialogs).toHaveCount(0)
  await expectNoDispatch(page, traffic)
})

test('撤权后迟到的报价不打开确认或派单', async ({ page }) => {
  const started = deferred()
  const release = deferred()
  const traffic = await openProject(page, async () => {
    started.resolve()
    await release.promise
    return quotePayload()
  })
  await started.promise
  const received = page.waitForResponse((r) => r.url().endsWith('/video/quote'))
  await setScope(page, { canWrite: false })
  await expect(page.getByTestId('video-readonly-note')).toBeVisible()
  release.resolve()
  await (await received).finished()
  await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
  await expectNoDispatch(page, traffic)
})

test('已撤销或确认后同轮撤销均不交付令牌，关闭后回焦', async ({ page }) => {
  const traffic = await setupHarness(page)
  await openVideo(page)
  await loadConfirmation(page)
  const trigger = page.getByTestId('video-param-prompt')
  await trigger.focus()
  const result = await page.evaluate(async (value) => {
    const api = (window as unknown as { videoPrice: typeof import('../lib/video-price.ts') }).videoPrice
    const quote = api.parseVideoQuote(value)
    const controller = new AbortController()
    const reason = new Error('撤销生成')
    const pending = api.confirmVideo(quote, '测试模型', undefined, controller.signal)
    const dialog = document.querySelector('dialog[open]')!
    dialog.querySelectorAll('button')[1]!.click()
    controller.abort(reason)
    const cancelled = await pending.catch((error) => error === reason)
    const expired = api.confirmVideo(quote, '已过期', undefined, controller.signal)
    const unexpected = document.querySelector<HTMLDialogElement>('dialog[open]')
    unexpected?.close()
    return [cancelled, !unexpected, await expired.catch((error) => error === reason)]
  }, quotePayload().quote)
  expect(result).toEqual([true, true, true])
  await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expectNoDispatch(page, traffic, 0)
})

test('暂不生成与 Esc 只取消本次确认，焦点回到提交入口', async ({ page }) => {
  const traffic = await openProject(page)
  const dialog = page.getByRole('dialog', { name: '确认视频费用' })
  const submit = page.getByTestId('video-submit')
  const cancel = dialog.getByRole('button', { name: '暂不生成' })
  await expect(cancel).toBeFocused()
  await cancel.click()
  await expect(dialog).toHaveCount(0)
  await expect(submit).toBeFocused()
  await expectNoDispatch(page, traffic)
  await submit.press('Enter')
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(submit).toBeFocused()
  await expectNoDispatch(page, traffic, 2)
})
