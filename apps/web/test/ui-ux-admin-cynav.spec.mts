import { expect, test, type Locator, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  openAdminFromOverview,
  openAdminSection,
  seedAdminFixtures,
  switchAdminWorkbench,
} from './support/ic-012-admin-flow.mts'
import { createProject } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'

test.use({ hasTouch: true })

async function capture(page: Page, name: string, fullPage = false) {
  await page.screenshot({ path: test.info().outputPath(name + '.png'), fullPage, animations: 'disabled' })
}

async function layouts(page: Page, name: string, controls: Locator) {
  for (const width of [
    390,
    820,
    1440,
    ...(name === 'admin' ? [699, 700, 701, 719, 720, 721] : [479, 480, 481, 759, 760, 761, 899, 900, 901]),
  ]) {
    const main = [390, 820, 1440].includes(width)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'light' ? 'no-preference' : 'reduce',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(async () => {
        await document.fonts.ready
        window.scrollTo(0, 0)
      })
      const boxes = await controls.evaluateAll((nodes) =>
        nodes.map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, height, el.scrollWidth, el.clientWidth]
        }),
      )
      console.log(name, width, colorScheme, JSON.stringify(boxes))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if (main) {
        const id = name + '-' + width + '-' + colorScheme
        await capture(page, id)
        await capture(page, id + '-full', true)
      }
    }
  }
}

async function checkUsageRecovery(page: Page) {
  let release: (() => void) | undefined
  const ready = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/usage/summary',
    async (route) => {
      await ready
      await route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })
    },
    { times: 1 },
  )
  await page.getByTestId('admin-section-tab-usage').click()
  try {
    await expect(page.getByTestId('admin-usage-loading')).toBeVisible()
    await capture(page, 'loading', true)
  } finally {
    release?.()
  }
  await expect(page.getByTestId('admin-usage-error')).toBeVisible()
  await capture(page, 'failure', true)
  const refresh = page.getByTestId('admin-refresh')
  await refresh.press('Enter')
  await expect(page.getByTestId('admin-usage-ledger-empty')).toBeVisible()
  await expect(page.getByTestId('admin-usage-error')).toHaveCount(0)
  await capture(page, 'empty', true)
}

async function checkUsageLedger(page: Page) {
  const refresh = page.getByTestId('admin-refresh')
  await page.route(
    '**/usage/summary',
    async (route) => {
      const response = await route.fetch()
      const summary = (await response.json()) as {
        counts: { ledgerEntries: number }
        ledgerEntries: Record<string, unknown>[]
      }
      summary.counts.ledgerEntries = 1
      summary.ledgerEntries = [
        {
          id: 'entry',
          unit: 'provider_fee_micros',
          kind: 'release',
          taskId: 'local',
          reservationId: 'r',
          reason: '合成冲减',
          feeCurrency: 'CNY',
          reservedDelta: -1,
          settledDelta: 0,
          reversedDelta: 0,
          reservedDeltaCny: { currency: 'CNY', amount: '-0.000001' },
          settledDeltaCny: { currency: 'CNY', amount: '0.000000' },
          reversedDeltaCny: { currency: 'CNY', amount: '0.000000' },
        },
      ]
      await route.fulfill({ response, json: summary })
    },
    { times: 1 },
  )
  await refresh.press('Enter')
  const ledger = page.getByTestId('admin-usage-ledger')
  const labels = ['单位', '类型', '预占增量', '结算增量', '冲正增量', '原因']
  await expect(ledger.getByRole('columnheader')).toHaveText(labels)
  await expect(ledger).toContainText('-0.000001 元')
  await openAdminSection(page, 'users')
  await expect(ledger).toBeHidden()
  await openAdminSection(page, 'usage')
  await layouts(page, 'admin', page.getByRole('tab'))
  const region = page.getByRole('region', { name: '用量账本流水表格' })
  for (const width of [699, 700, 701]) {
    const gap = await region.evaluate((el) => innerWidth - el.clientWidth)
    await page.setViewportSize({ width: width + gap, height: 900 })
    await expect.poll(() => region.evaluate((el) => el.clientWidth)).toBe(width)
    await expect(ledger.getByRole('columnheader')).toHaveText(labels)
    for (const label of labels)
      await expect(ledger.locator('td').getByText(label, { exact: true })).toBeVisible({
        visible: width <= 700,
      })
    await region.focus()
    await expect(region).toBeFocused()
    await capture(page, 'ledger-' + width, true)
  }
}

async function checkNav(page: Page, url: string, name: string) {
  await page.goto(url, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('history-project-name')).toHaveText(name)
  const nav = page.getByRole('navigation', { name: '项目导航' })
  const links = nav.getByRole('link')
  await expect(page.getByTestId('back-to-workbench')).toBeVisible()
  await expect(page.getByTestId('history-edit-approvals-link')).toBeVisible()
  await expect(links).toHaveCount(11)
  await expect(nav.locator('[aria-current=page]')).toHaveText('历史成片')
  await layouts(page, 'cy', links)
  await page.setViewportSize({ width: 390, height: 844 })
  await links.first().focus()
  await page.keyboard.press('Tab')
  await expect(links.nth(1)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(links.first()).toBeFocused()
  await page.keyboard.press('Enter')
  const button = page.getByRole('button', { name: /项目导航/u })
  await button.press('Enter')
  await expect(links).toHaveCount(11)
  await page.keyboard.press('Tab')
  await expect(links.first()).toBeFocused()
  await capture(page, 'menu')
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await expect(nav).toBeHidden()
  await button.tap()
  await nav.getByText('历史成片').tap()
  await expect(page).toHaveURL(url)
  const details = page.locator('details').filter({ has: page.getByTestId('history-project-name') })
  await details.locator('summary').click()
  const projectName = page.getByTestId('history-project-name')
  await expect(projectName).toBeVisible()
  const nameBox = await projectName.boundingBox()
  expect(nameBox).not.toBeNull()
  expect(nameBox!.x + nameBox!.width).toBeLessThanOrEqual(390)
  await capture(page, 'long-name')
}

test('IC-012 用量失败重试、分区复访和切台，CY 长项目名导航与回焦不写入', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    await seedAdminFixtures(s)
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await login(page, s.webBase, s.ownerCookie)
    const name = '冬日旅行 · 第十二集 ' + 'LongProject2026'.repeat(3)
    const project = await createProject(s.apiBase, s.ownerCookie, s.workspaceId, 'cy', name)
    const calls: string[] = []
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname
      if (path.startsWith('/api/')) calls.push(req.method() + ' ' + path)
    })
    await openAdminFromOverview(page, s)
    await checkUsageRecovery(page)
    await checkUsageLedger(page)
    expect(calls.filter((path) => path.endsWith('/usage/summary'))).toHaveLength(3)
    calls.length = 0
    await switchAdminWorkbench(page, 'cy')
    await expect(page.getByTestId('admin-section-tab-usage')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('admin-section-panel-usage')).toBeVisible()
    await expect(page.getByTestId('admin-usage-ledger-empty')).toBeVisible()
    const cyCalls = calls.splice(0)
    expect(cyCalls.filter((path) => path.endsWith('/usage/summary'))).toHaveLength(1)
    expect(
      cyCalls.filter((path) => path.startsWith('/api/workbench/') && !path.endsWith('/usage/summary')),
    ).toEqual([])
    expect(cyCalls.filter((path) => !path.startsWith('GET '))).toEqual([])
    await switchAdminWorkbench(page, 'ic')
    await expect(page.getByTestId('admin-section-tab-usage')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('admin-section-panel-usage')).toBeVisible()
    await expect(page.getByTestId('admin-usage-ledger-empty')).toBeVisible()
    const adminCalls = calls.splice(0)
    expect(adminCalls.filter((path) => path.endsWith('/usage/summary'))).toHaveLength(1)
    expect(
      adminCalls.filter((path) => path.startsWith('/api/workbench/') && !path.endsWith('/usage/summary')),
    ).toEqual([])
    expect(adminCalls.filter((path) => !path.startsWith('GET '))).toEqual([])
    console.log('admin', adminCalls.length, 'requests', adminCalls)
    await checkNav(
      page,
      s.webBase + '/workbench/cy/projects/' + project.id + '/history?workspaceId=' + s.workspaceId,
      name,
    )
    expect(calls.filter((path) => !path.startsWith('GET '))).toEqual([])
    console.log('cy', calls.length, 'requests', calls)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
