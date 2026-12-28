import { openingBudgetRequest } from '../app/admin/roles/workflow-budget-client.ts'
import { deferred } from '../../api/test/support/worker-platform-proxy.mts'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'
import {
  fixture,
  selectMember,
  missing,
  openBoth,
  price,
  finish,
  recipes,
} from './sh-workflow-budget-flow.mts'
import { resumeRun } from './support/sh-005-workflow-web-flow.mts'

import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'
import { setup, usage, type Context } from './sh-workflow-run-fixture.mts'

async function manage(page: Page, c: Context) {
  await login(page, c.s.webBase, c.cy.owner.cookie)
  await page.goto(c.s.webBase + '/workbench')
  await page.locator('[data-workbench=cy]').getByRole('link', { name: '成员管理' }).click()
  await page.getByText('工作流预算与定价', { exact: true }).click({ timeout: 5000 })
  await page.getByLabel('运行成员').selectOption(c.user.userId)
  await expect(page.getByText('尚未开通费用账户')).toBeVisible()
}
test('QA-SHARED 工作台管理员为本台成员开通工作流预算', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const c = await setup(s)
    await manage(page, c)
    const field = page.getByLabel('费用上限（人民币元）')
    await expect(field).toHaveValue('')
    await field.fill('3.256800')
    await page.getByRole('button', { name: '开通费用账户' }).click()
    await page.getByRole('button', { name: '确认开通' }).click()
    await expect(page.getByRole('status')).toContainText('已开通')
    expect((await usage(c, c.cy)).accounts).toMatchObject([
      { limitAmountCny: { currency: 'CNY', amount: '3.256800' }, userId: c.user.userId },
    ])
    expect((await usage(c, c.ic)).accounts).toHaveLength(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

for (const wb of ['ic', 'cy', 'jm'] as const) {
  test(
    'QA-SHARED ' + wb + ' 本台管理员网页开户与发布定价，运行人恢复同一工作流',
    async ({ page, browser }, info) => {
      const s = await startWorkflowWebServices()
      const manager = await browser.newPage({
        serviceWorkers: 'block',
        viewport: { width: 390, height: 844 },
      })
      const blocked: string[] = []
      try {
        for (const p of [page, manager]) await blockExternal(p, s.webBase, blocked)
        const f = await fixture(s, wb)
        const id = await missing(manager, page, f)
        await selectMember(manager, f)
        await openBoth(manager)
        await resumeRun(page, id)
        await expect(page.getByTestId('workflow-run')).toContainText('PRICING_RULE_MISSING')
        expect(s.simulator.executions.size).toBe(0)
        if (wb === 'ic') {
          await price(manager, 'node_frame', 1, '4.000000')
          await resumeRun(page, id)
          await expect(page.getByTestId('workflow-run')).toContainText('BUDGET_EXCEEDED')
          expect(s.simulator.executions.size).toBe(0)
          expect((await f.summary()).reservations).toHaveLength(0)
        }
        for (const task of recipes[wb]) await price(manager, task, wb === 'ic' ? 2 : 1)
        expect(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        await expect(manager.getByTestId('workflow-budget')).toContainText(
          '本次已发布任务 · ' + recipes[wb].join('、'),
        )
        await manager.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
        await manager.screenshot({ fullPage: true, path: info.outputPath('budget.png') })
        await resumeRun(page, id)
        await finish(page, f, id)
        expect(blocked).toEqual([])
      } finally {
        await manager.close()
        await s.close()
      }
    },
  )
}

async function reviewFee(p: Page, value: string) {
  await p.getByLabel('费用上限（人民币元）').fill(value)
  await p.getByRole('button', { name: '开通费用账户' }).click()
}
test('QA-SHARED 拒绝非法金额和时长，取消不写，撤权后旧确认失效', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const f = await fixture(s, 'jm')
    await selectMember(page, f)
    for (const bad of ['0', '-1', '+1', '01', '1.0000001', '1e2', ' 1', '9007199254.740992']) {
      await reviewFee(page, bad)
      await expect(page.getByTestId('workflow-budget').getByRole('alert')).toContainText('请输入正数')
      await expect(page.getByText('确认开通')).toHaveCount(0)
    }
    await page.getByLabel('计算时长上限（毫秒）').fill('1.2')
    await page.getByText('开通计算时长账户', { exact: true }).click()
    await expect(page.getByTestId('workflow-budget').getByRole('alert')).toContainText('毫秒须为安全整数')
    await reviewFee(page, '9007199254.740991')
    await expect(page.getByText(/仅为以上成员/)).toContainText('9007199254.740991 元')
    await page.getByRole('button', { name: '取消', exact: true }).click()
    expect((await f.summary()).accounts).toHaveLength(0)
    await reviewFee(page, '1')
    await f.assign(f.user.userId, 'viewer')
    await page.getByText('确认开通').click()
    await expect(page.getByTestId('workflow-budget').getByRole('alert')).toContainText('授权或开通状态已变化')
    await f.assign(f.user.userId, 'member')
    await selectMember(page, f)
    await reviewFee(page, '1')
    await f.assign(f.manager.userId, 'viewer')
    await page.getByText('确认开通').click()
    await expect(page.getByTestId('workflow-budget').getByRole('alert')).toContainText('授权或开通状态已变化')
    expect((await f.summary()).accounts).toHaveLength(0)
    const url = page.url()
    for (const account of [f.manager, f.user, await ensurePlatformAdminSession(s.apiBase)]) {
      await login(page, s.webBase, account.cookie)
      await page.goto(url)
      await expect(page.getByTestId('workflow-budget')).toHaveCount(0)
    }
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('QA-SHARED 迟到开户回执不跨人，旧页面不能覆盖已开账户', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  const release = deferred()
  const old = await page.context().newPage()
  try {
    await blockExternal(page, s.webBase, blocked)
    const f = await fixture(s, 'cy')
    await selectMember(old, f)
    await reviewFee(old, '5')
    await selectMember(page, f)
    await reviewFee(page, '0.000001')
    const arrived = deferred()
    await page.route(
      (url) => url.origin === s.webBase && url.pathname === '/admin/roles',
      async (route) => {
        if (route.request().method() !== 'POST') return route.fallback()
        const response = await route.fetch({ maxRedirects: 0 })
        arrived.resolve()
        await release.promise
        await route.fulfill({ response })
      },
    )
    await page.getByText('确认开通').click()
    await arrived.promise
    await page.getByLabel('运行成员').selectOption(f.manager.userId)
    release.resolve()
    await expect(page.getByText('尚未开通费用账户')).toBeVisible()
    await expect(page.getByTestId('workflow-budget')).not.toContainText('已开通 ·')
    await old.getByText('确认开通').click()
    await expect(old.getByTestId('workflow-budget').getByRole('alert')).toContainText('账户已存在')
    await page.getByLabel('运行成员').selectOption(f.user.userId)
    await expect(page.getByText('费用上限 0.000001 元', { exact: true })).toBeVisible()
    await expect(page.getByLabel('费用上限（人民币元）')).toHaveCount(0)
    expect((await f.summary()).accounts).toMatchObject([{ limitAmount: 1, userId: f.user.userId }])
    expect(blocked).toEqual([])
  } finally {
    release.resolve()
    await old.close()
    await s.close()
  }
})

test('QA-SHARED 网页开户请求绑定当前开通', () => {
  const req = openingBudgetRequest(
    { space: 'space_1', workbench: 'cy', entitlementId: 'ent_opening_1' },
    'user_1',
    { unit: 'provider_fee_micros' },
  )
  expect(req).toMatchObject({
    method: 'PUT',
    path: '/v1/workbench/workspaces/space_1/workbenches/cy/usage/budgets',
    body: { userId: 'user_1', createOnly: true, entitlementId: 'ent_opening_1' },
  })
  expect(() =>
    openingBudgetRequest(
      { space: 'space_1', workbench: 'other' as 'cy', entitlementId: 'ent_opening_1' },
      'user_1',
      { unit: 'provider_fee_micros' },
    ),
  ).toThrow('授权编号无效')
})
