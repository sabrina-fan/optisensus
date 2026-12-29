import { videoBill } from './support/jm-cny-gateway.mts'
import { asRecord } from '../lib/identity-client.ts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import * as generation from './support/jm-010-generation-web-flow.mts'

async function capture(page: Page) {
  const drawer = page.getByRole('dialog', { name: '费用估算' })
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(drawer).toBeVisible()
    expect(await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page
        .getByTestId('narration-budget-row-1')
        .evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.screenshot({ path: test.info().outputPath(width + '-' + colorScheme + '.png') })
    }
  }
}

async function budgetFlow(page: Page, services: NarrationWebServices, id: string, version: number) {
  // 正常写入会递增版本。仅固定 Web 看到的版本，预留、释放和查账都走隔离服务。
  let loseReceipt = false
  const keys: string[] = []
  await page.route(services.webBase + '/**/tasks/' + id + '/budget**', async (route) => {
    const request = route.request()
    const reserving = request.url().endsWith('/reserve')
    if (reserving) {
      const key = asRecord(request.postDataJSON())?.idempotencyKey
      if (typeof key !== 'string') throw new Error('缺少预留键')
      keys.push(key)
    }
    const response = await route.fetch({ maxRedirects: 0 })
    const body = asRecord(await response.json())
    const task = asRecord(body?.task)
    if (!body || !task) throw new Error('缺少预算任务')
    if (reserving && loseReceipt) {
      loseReceipt = false
      expect(body.replayed).toBe(false)
      await route.abort('failed')
      return
    }
    task.version = version
    await route.fulfill({ response, json: body })
  })
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(new URL(r.url()).pathname.split('/').pop() ?? '')
  })
  const reserve = page.getByTestId('narration-budget-reserve-1')
  const total = page.getByTestId('narration-budget-reserved-total')
  const release = page.locator('[data-testid^="narration-budget-release-"]')
  async function submit() {
    await expect(reserve).toBeEnabled()
    const response = page.waitForResponse((r) => r.url().endsWith('/budget/reserve'))
    await reserve.press('Enter')
    const result = await response
    expect(result.status()).toBe(200)
    return { key: keys.at(-1), replayed: asRecord(await result.json())?.replayed }
  }
  return {
    reserve,
    total,
    release,
    submit,
    keys,
    writes,
    dropNextReceipt: () => {
      loseReceipt = true
    },
  }
}

async function verifyReservations(page: Page, services: NarrationWebServices, id: string, version: number) {
  const { reserve, total, release, submit, keys, writes, dropNextReceipt } = await budgetFlow(
    page,
    services,
    id,
    version,
  )
  const first = await submit()
  expect(first.replayed).toBe(false)
  await expect(total).toHaveText('已预留 0.000500 元')
  await expect(release).toBeEnabled()
  await release.press('Space')
  await expect(page.getByText(/已取消并释放预留/).first()).toBeVisible()
  await expect(total).toHaveText('已预留 0.000000 元')
  await page.getByTestId('narration-budget-refresh').click()
  const next = await submit()
  await expect(total).toHaveText('已预留 0.000500 元')
  const budget = await generation.getBudgetViaApi(services, id)

  await capture(page)

  expect(writes).toEqual(['reserve', 'release', 'reserve'])
  expect(services.simulator.operations).toHaveLength(0)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v' + version)
  expect(next.key).not.toBe(first.key)
  expect(next.replayed).toBe(false)
  expect(budget).toMatchObject({
    reserved_total: 500,
    actual_spent_total: 0,
    account: { reserved_amount: 500 },
    reconciliation: { balanced: true },
  })
  await expect(reserve).toBeDisabled()
  await expect(release).toBeEnabled()
  await release.press('Space')
  await expect(total).toHaveText('已预留 0.000000 元')
  dropNextReceipt()
  await expect(reserve).toBeEnabled()
  await reserve.dblclick()
  await expect(page.getByTestId('narration-notice')).toHaveAttribute('data-tone', 'error')
  expect(keys).toHaveLength(3)
  expect(keys[2]).not.toBe(next.key)
  const retry = await submit()
  expect(retry).toEqual({ key: keys[2], replayed: true })
  await expect(total).toHaveText('已预留 0.000500 元')
  const final = await generation.getBudgetViaApi(services, id)
  expect(final.requests.map((r) => r.status).sort()).toEqual(['cancelled', 'cancelled', 'reserved'])
  expect(final.account?.reserved_amount).toBe(500)
  expect(writes).toEqual(['reserve', 'release', 'reserve', 'release', 'reserve', 'reserve'])
  expect(services.simulator.operations).toHaveLength(0)

  return {
    version,
    first,
    next,
    retry,
    keys,
    writes,
    reserved: final.reserved_total,
    actual: final.actual_spent_total,
  }
}

test('JM-009 同版释放后再预留只占一次额度', async ({ page }) => {
  const services = await startNarrationWebServices({
    bill: videoBill(),
    screenshotDir: test.info().outputPath('budget'),
    label: 'JM-009',
    batch: 'jm009again',
    media: true,
  })
  try {
    generation.seedGenerationWebProfiles(services)
    await generation.seedGenerationWebUsage(services)
    const id = await generation.createGenerationTaskViaApi(services, {
      name: '海风',
      profileKey: generation.WEB_GEN_PROFILE,
      segments: [{ text: '海风轻轻吹过。', duration: 5 }],
    })
    const version = (await generation.getTaskViaApi(services, id)).version
    if (typeof version !== 'number') throw new Error('缺少任务版本')
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [services.assetsBase])
    await loginNarration(page, services)
    await openNarrationPage(page, services, true)
    await generation.openGenerationTask(page, services, id)
    await expect(page.getByTestId('narration-page')).not.toContainText('微元')
    await expect(page.getByTestId('narration-task-budget')).toHaveAccessibleName(/人民币/)
    await page.getByRole('button', { name: 'API 预算 0.005000 元' }).click()
    const evidence = await verifyReservations(page, services, id, version)
    expect(blocked).toEqual([])
    await test.info().attach('ledger.json', {
      body: JSON.stringify({ ...evidence, blocked }),
      contentType: 'application/json',
    })
  } finally {
    await services.close()
  }
})
