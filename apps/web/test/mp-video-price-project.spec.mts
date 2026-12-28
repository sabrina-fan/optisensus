import { expect, test, type Page, type Locator } from '@playwright/test'
import { fillPrompt, selectModel } from './support/ic-008-video-flow.mts'
import { submitInvocationsOf } from './support/ic-008-video-runtime.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  bill as charges,
  price,
  profileKey,
  project,
  startPricing,
} from './support/mp-video-price-project.mts'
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

async function preview(page: Page, text: string, file: string) {
  await page.getByTestId('video-submit').click()
  const dialog = page.getByTestId('video-cost-confirm')
  await expect(dialog).toContainText(text)
  await expect(dialog).toContainText('取消也可能产生费用')
  await dialog.screenshot({ path: test.info().outputPath(file + '.png') })
}

async function rejectStale(page: Page) {
  price('admin', '0.200000')
  await preview(page, '管理员估价 ¥0.20', 'admin')
  price('provider', '0.000000')
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/models/generate') && r.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  const result = await response
  expect(result.status()).toBe(409)
  expect(await result.json()).toMatchObject({ code: 'PRICE_CHANGED' })
  await expect(page.getByText(/报价已变更，请刷新/).first()).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('changed.png'), fullPage: true })
}

async function rejectedQuote(page: Page, code: string) {
  const response = page.waitForResponse((r) => r.url().endsWith('/video/quote'))
  await page.getByTestId('video-submit').click()
  const result = await response
  expect(result.status(), await result.text()).toBe(409)
  expect(await result.json()).toMatchObject({ code })
  await expect(page.getByText(code === 'BUDGET_EXCEEDED' ? /预算不足/ : /预算账户/).first()).toBeVisible()
  await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath(code + '.png'), fullPage: true })
}

const risk = '费用未知，实扣可能超出预算'

type Target = Awaited<ReturnType<typeof project>>
async function verifyPricing(page: Page, target: Target) {
  price('unknown', null)
  await rejectedQuote(page, 'BUDGET_ACCOUNT_MISSING')
  await target.fund()
  price('provider', '20.000000')
  await rejectedQuote(page, 'BUDGET_EXCEEDED')
  await rejectStale(page)
}

async function checkLateBill(page: Page, bill: Locator) {
  charges.confirmed = true
  for (const [refund, net] of [
    [null, '3.25'],
    ['1.000000', '2.25'],
    ['2.000000', '1.25'],
  ] as const) {
    charges.refund = refund
    await bill.getByText('查询原单').click()
    await expect(bill).toContainText('净额 ¥' + net)
  }
  await page.reload()
  await expect(bill).toContainText('实扣 ¥3.25 · 累计退款 ¥2.00 · 净额 ¥1.25')
  await bill.screenshot({ path: test.info().outputPath('refund.png') })

  await expect(bill).toContainText('已超预算')
}

async function openProject(page: Page, target: Target) {
  await blockExternal(page, services.webBase, services.blocked, [services.assets.url])
  await loginBrowserAccount(page, services.webBase, target.email)
  await page.goto(target.url)
}
async function fillScene(page: Page, text: string) {
  await selectModel(page, profileKey)
  await page.getByTestId('video-resolution').selectOption('720p')
  await fillPrompt(page, text)
}

for (const wb of ['ic', 'cy'] as const) {
  test('MP-VIDEO-PRICE ' + wb + ' 已知价格确认、受理和重开', async ({ page }) => {
    const target = await project(services, wb, 'known')
    await target.fund()
    await openProject(page, target)
    const start = services.modelSimulator.operations.length
    for (const [source, amount, text] of [
      ['provider', '0.120000', '渠道报价 ¥0.12'],
      ['admin', '0.200000', '管理员估价 ¥0.20'],
      ['provider', '0.000000', '渠道报价 ¥0.00'],
    ] as const) {
      price(source, amount)
      await fillScene(page, '合成场景 ' + text)
      await preview(page, text, amount)
      await page.getByRole('button', { name: '确认生成', exact: true }).click()
      const row = page.locator('article').filter({ hasText: charges.priceVersion })
      await expect(row).toContainText(text + ' · 实扣待核')
      await page.reload()
      await expect(row).toContainText(text + ' · 实扣待核')
      await row.screenshot({ path: test.info().outputPath('history-' + amount + '.png') })
    }
    expect(submitInvocationsOf(services.modelSimulator, start)).toHaveLength(3)
  })

  for (const terminal of ['cancelled', 'failed'] as const) {
    test('MP-VIDEO-PRICE ' + wb + ' 未知价确认、重开查原单与迟到扣退 ' + terminal, async ({ page }) => {
      const target = await project(services, wb, terminal)
      await openProject(page, target)
      await fillScene(page, '合成日出')
      const start = services.modelSimulator.operations.length

      if (terminal === 'cancelled') {
        await verifyPricing(page, target)
        expect(submitInvocationsOf(services.modelSimulator, start)).toHaveLength(0)
        await page.reload()
        await fillScene(page, '合成日出重试')
      } else await target.fund()
      price('unknown', null)
      await preview(page, risk, 'unknown')
      await expect(page.getByTestId('video-cost-confirm')).toContainText('本次不预留人民币额度')
      await page.getByRole('button', { name: '知悉风险，继续生成' }).click()
      const bill = page.locator('article').filter({ hasText: 'price-unknown-null' })
      await expect(bill).toContainText(risk + ' · 实扣待核')
      await page.reload()
      await expect(bill).toContainText(risk + ' · 实扣待核')
      await bill.screenshot({ path: test.info().outputPath('reopened.png') })

      if (terminal === 'cancelled') {
        page.once('dialog', (dialog) => dialog.accept())
        await bill.getByText('取消生成').click()
        await expect(bill).toContainText('已取消')
      } else {
        const [op] = submitInvocationsOf(services.modelSimulator, start)
        const invocation = op && services.modelSimulator.invocation(target.ns, op.invocationId)
        if (!invocation) throw new Error('未找到受理的原单')
        Object.assign(invocation, {
          status: 'failed',
          error: { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false },
          completedAt: new Date().toISOString(),
        })
        await bill.getByText('查询原单').click()
        await expect(bill).toContainText('失败')
      }
      await expect(bill).toContainText(risk + ' · 实扣待核')
      await bill.screenshot({ path: test.info().outputPath('pending.png') })
      await checkLateBill(page, bill)
      expect(submitInvocationsOf(services.modelSimulator, start)).toHaveLength(1)
    })
  }
}
