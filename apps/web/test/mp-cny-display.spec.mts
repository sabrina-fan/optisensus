import { expect, test, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAs } from './support/sh-004-models-web-flow.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'
import { openAdminFromOverview, openAdminSection, seedAdminFixtures } from './support/ic-012-admin-flow.mts'
import { startFrameWebServices } from './support/frame-jobs-web-services.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { openFrameJobs } from './support/frame-jobs-web-fixtures.mts'
import {
  assertAcceptedLedger,
  assertComposerMeta,
  assertSucceededSettlement,
} from './support/frame-jobs-web-submit-checks.mts'
import { clickReconcile, expectJobStatus, readJobIdentity } from './support/frame-jobs-web-common.mts'
import { setupImageCreationRuntime, IC007_PROFILES } from './support/ic-007-image-runtime.mts'
import {
  blockLocal,
  loginImageUser,
  openImageWorkbench,
  fillImageForm,
  submitImageForm,
  expectTaskStatus,
} from './support/ic-007-image-flow.mts'

const cny = (amount: string) => ({ currency: 'CNY', amount })
const unit = 'provider_fee_micros'
const totals = {
  limitAmount: 100000000,
  reservedAmount: 5000000,
  settledAmount: 3256800,
  reversedAmount: 0,
  availableAmount: 91743200,
}
const bill = {
  status: 'ok',
  totals,
  counts: { accounts: 1, reservations: 1, ledgerEntries: 1 },
  accounts: [
    {
      id: 'local',
      unit,
      ...totals,
      limitAmountCny: cny('100.000000'),
      reservedAmountCny: cny('5.000000'),
      settledAmountCny: cny('3.256800'),
      reversedAmountCny: cny('0.000000'),
      availableAmountCny: cny('91.743200'),
    },
  ],
  reservations: [
    {
      id: 'r',
      unit,
      status: 'reserved',
      estimatedAmountCny: cny('5.000000'),
      settledAmountCny: cny('0.000000'),
      measuredQuantityCny: null,
      reversedAmountCny: cny('0.000000'),
      executionId: null,
      usageId: null,
    },
  ],
  ledgerEntries: [
    {
      id: 'entry',
      unit,
      kind: 'release',
      taskId: 'local',
      reservationId: 'r',
      reason: null,
      reservedDeltaCny: cny('-0.000001'),
      settledDeltaCny: cny('0.000000'),
      reversedDeltaCny: cny('0.000000'),
    },
  ],
}

async function checkAmountTable(
  table: Locator,
  width: number,
  layout: 'labels' | 'columns',
  headers: string[],
) {
  await expect(table.getByRole('columnheader')).toHaveText(headers)
  const cells = table.getByRole('cell')
  const rows = await table.getByRole('row').count()
  expect(rows).toBeGreaterThan(1)
  await expect(cells).toHaveCount((rows - 1) * headers.length)
  const clipped = await cells.evaluateAll((nodes) => {
    const wrap = nodes[0]!.closest('table')!.parentElement!
    const bounds = wrap.getBoundingClientRect()
    return nodes.flatMap((node) => {
      const box = node.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(node)
      const outside = box.left < bounds.left - 1 || box.right > bounds.right + 1
      const cropped = Array.from(range.getClientRects()).some(
        (rect) => rect.left < box.left - 1 || rect.right > box.right + 1 || rect.bottom > box.bottom + 1,
      )
      return outside || cropped || node.scrollWidth > node.clientWidth + 1 ? [node.textContent] : []
    })
  })
  expect(clipped, `${width}px 账表单元格超出容器或内容被裁切`).toEqual([])
  for (const [i, cell] of (await cells.all()).entries()) {
    const label = cell.getByText(headers[i % headers.length]!, { exact: true })
    await expect(label).toBeVisible({ visible: layout === 'labels' })
    await expect(label).toHaveAttribute('aria-hidden', 'true')
  }
}

test('MP-CNY 管理后台用量按人民币展示双字段，保留未知与冲减', async ({ page }) => {
  const services = await startModelWebServices()
  try {
    await seedAdminFixtures(services)
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginAs(page, services)
    await openAdminFromOverview(page, services)
    await openAdminSection(page, 'usage')
    const panel = page.getByTestId('admin-usage-section')
    await expect(panel.getByTestId('admin-usage-cny-limit')).toHaveText('0.100000 元')
    await openAdminSection(page, 'skills')
    await expect(page.getByTestId('admin-extension-row')).toHaveCount(4)
    await openAdminSection(page, 'usage')
    await panel.screenshot({ path: test.info().outputPath('local.png') })
    await page.route('**/usage/summary', (route) => route.fulfill({ json: bill }))
    await page.reload()
    await openAdminSection(page, 'skills')
    await expect(page.getByTestId('admin-extension-row')).toHaveCount(4)
    await openAdminSection(page, 'models')
    await expect(page.getByTestId('admin-model-profile-row')).toHaveCount(1)
    await openAdminSection(page, 'usage')
    await expect(panel.getByTestId('admin-usage-cny-limit')).toHaveText('100.000000 元')
    await expect(panel.getByTestId('admin-usage-cny-available')).toHaveText('91.743200 元')
    await expect(panel.getByTestId('admin-usage-reservation-row')).toContainText('实测 待核对')
    await expect(panel.getByTestId('admin-usage-ledger-row')).toContainText('-0.000001 元')
    await expect(panel.getByTestId('admin-usage-cny-settled')).toHaveText('3.256800 元')
    await expect(panel.getByTestId('admin-usage-reservation-row')).toContainText('冲正 0.000000 元')
    expect(await panel.innerText()).not.toMatch(/微元|积分|micros/u)
    for (const width of [1180, 360]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      await panel.screenshot({ path: test.info().outputPath('contract-' + width + '.png') })
      await checkAmountTable(
        panel.getByTestId('admin-usage-ledger'),
        width,
        width === 360 ? 'labels' : 'columns',
        ['单位', '类型', '预占增量', '结算增量', '冲正增量', '原因'],
      )
    }
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('MP-CNY 旧取帧详情按元展示预估与结算，毫秒保持原单位', async ({ page }) => {
  const services = await startFrameWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginBrowserAccount(page, services.webBase, services.account.email)
    await openFrameJobs(page, services, services.project.id)
    await assertComposerMeta(page)
    await page.getByTestId('frame-attach-submit').click()
    await expectJobStatus(page, 'accepted')
    await assertAcceptedLedger(page)
    const { jobId, executionId } = await readJobIdentity(page)
    services.simulator.complete(executionId)
    await clickReconcile(page)
    await expectJobStatus(page, 'succeeded')
    await assertSucceededSettlement(page, services, jobId)
    const usage = page.getByTestId('frame-job-card').getByText('执行记录与用量', { exact: true })
    await expect(usage).toBeVisible()
    await usage.click()
    const section = page.getByTestId('frame-job-usage-section')
    await expect(section).toBeVisible()
    await page.getByTestId('frame-event-panel').locator('summary').click()
    await expect(page.getByTestId('frame-event-item').first()).toBeVisible()
    const row = page.locator('[data-testid="frame-reservation"][data-unit="provider_fee_micros"]')
    await expect(row).toBeVisible()
    await expect(row).toContainText('0.000300 元')
    await expect(row).toContainText('0.000360 元')
    await row.screenshot({ path: test.info().outputPath('frame.png') })
    // 920px 时工作区切为单栏，账表容器与 1600px 双栏时一样超过 700px。
    const table = section.getByTestId('frame-reservations')
    for (const [width, layout] of [
      [1600, 'columns'],
      [1180, 'labels'],
      [920, 'columns'],
      [360, 'labels'],
    ] as const) {
      await page.setViewportSize({ width, height: 900 })
      await expect(section).toBeVisible()
      const containerWidth = await table.evaluate((el) => el.parentElement!.clientWidth)
      console.log('取帧账表', width, containerWidth, layout)
      if (layout === 'columns') expect(containerWidth).toBeGreaterThan(700)
      else expect(containerWidth).toBeLessThanOrEqual(700)
      await section.screenshot({ path: test.info().outputPath('frame-' + width + '.png') })
      await checkAmountTable(table, width, layout, [
        '单位',
        '模型',
        '状态',
        '预估',
        '实测',
        '结算',
        '冲正/释放原因',
      ])
    }
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('MP-CNY 图片模型回执主显人民币，重开不丢最小精度', async ({ page }) => {
  const runtime = await setupImageCreationRuntime()
  try {
    const blocked = await blockLocal(page, runtime)
    await loginImageUser(page, runtime)
    await openImageWorkbench(page, runtime)
    await fillImageForm(page, {
      prompt: '合成海风',
      profileKey: IC007_PROFILES.standard,
      aspectRatio: '16:9',
      countInput: '1',
    })
    const generation = page.waitForRequest(
      (req) => req.url().endsWith('/models/generate') && req.method() === 'POST',
    )
    await submitImageForm(page)
    expect((await generation).headers()['x-optisensus-money']).toBe('CNY')
    await expectTaskStatus(page, 'succeeded')
    const usage = page.getByTestId('image-task-usage')
    await expect(usage.getByTestId('model-fee-cny')).toHaveText('0.000080 元')
    await page.reload()
    await expect(usage.getByTestId('model-fee-cny')).toHaveText('0.000080 元')
    expect(await usage.innerText()).not.toMatch(/微元|积分|micros/u)
    await usage.screenshot({ path: test.info().outputPath('image.png') })
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})
