import { test, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'
import {
  decideStep,
  resumeRun,
  refreshRun,
  expectRunStatus,
  expectStepStatus,
} from './support/sh-005-workflow-web-flow.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import {
  advance,
  fund,
  price,
  usage,
  complete,
  publish,
  setup,
  type Context,
  type Target,
} from './sh-workflow-run-fixture.mts'

async function missing(page: Page, ctx: Context, target: Target) {
  const prior = ctx.s.simulator.executions.size
  await publish(page, ctx, target)
  await page.getByRole('button', { name: '运行已发布版本' }).click()
  await expectRunStatus(page, 'failed')
  const failed = page.getByTestId('workflow-run')
  await expect(failed).toContainText('BUDGET_ACCOUNT_MISSING')
  expect(ctx.s.simulator.executions.size).toBe(prior)
  await expect(page.getByTestId('workflow-failure-banner')).toContainText('工作台管理员')
  const id = await failed.getAttribute('data-run-id')
  expect(id).toBeTruthy()
  return id!
}

test('SH-ROLES 逐台授权后独立配置预算，成员完成已发布工作流', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const ctx = await setup(s)
    const id = await openBudget(page, ctx)
    await runEditing(page, ctx, id)
    await denyChanges(page, ctx, id)
    await runCanvas(page, ctx)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function openBudget(page: Page, ctx: Context) {
  const { s } = ctx
  const id = await missing(page, ctx, ctx.cy)
  expect(await usage(ctx, ctx.cy)).toMatchObject({ accounts: [], reservations: [], ledgerEntries: [] })
  await page.getByTestId('workflow-run').screenshot({ path: test.info().outputPath('missing.png') })
  await fund(ctx, ctx.cy, 10)
  await resumeRun(page, id)
  await expect(page.getByTestId('workflow-run')).toContainText('PRICING_RULE_MISSING')
  await expect(page.getByTestId('workflow-failure-banner')).toContainText('配置任务定价')
  await price(ctx, ctx.cy)
  await resumeRun(page, id)
  await expect(page.getByTestId('workflow-run')).toContainText('BUDGET_EXCEEDED')
  await expect(page.getByTestId('workflow-failure-banner')).toContainText('可用额度')
  expect(s.simulator.executions.size).toBe(0)
  expect(await usage(ctx, ctx.cy)).toMatchObject({ reservations: [], ledgerEntries: [] })
  await fund(ctx, ctx.cy, 10000)
  await resumeRun(page, id)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'draft-preview', 'running', 4)

  return id
}

async function runEditing(page: Page, ctx: Context, id: string) {
  const { s } = ctx
  const reserved = await usage(ctx, ctx.cy)
  expect(reserved.accounts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ unit: 'provider_fee_micros', reservedAmount: 100, settledAmount: 0 }),
      expect.objectContaining({ unit: 'compute_ms', reservedAmount: 50, settledAmount: 0 }),
    ]),
  )
  expect((await advance(ctx, ctx.cy, id)).status).toBe(200)
  expect(await usage(ctx, ctx.cy)).toEqual(reserved)
  complete(ctx, 1)
  await refreshRun(page, id)
  await expectRunStatus(page, 'waiting_confirmation')
  expect(s.simulator.executions.size).toBe(1)
  await decideStep(page, id, 'approval-gate', 'approve')
  await expectStepStatus(page, 'sample-render', 'running', 1)
  complete(ctx, 1)
  await refreshRun(page, id)
  await expectRunStatus(page, 'succeeded')
  await expect(page.getByTestId('workflow-step-output-sample-render')).toContainText('image/jpeg')
  await page.getByTestId('workflow-run').screenshot({ path: test.info().outputPath('completed.png') })

  await settled(ctx, ctx.cy, id, 2)
}

async function settled(ctx: Context, target: Target, id: string, count: number) {
  const final = await usage(ctx, target)
  if (target.workbench === 'cy') expect(await usage(ctx, target, ctx.user)).toEqual(final)
  expect(final.accounts).toHaveLength(2)
  expect(final.accounts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        unit: 'provider_fee_micros',
        reservedAmount: 0,
        settledAmount: 360 * count,
        settledAmountCny: null,
        availableAmount: 10000 - 360 * count,
      }),
      expect.objectContaining({
        unit: 'compute_ms',
        reservedAmount: 0,
        settledAmount: 1200 * count,
        availableAmount: 10000 - 1200 * count,
      }),
    ]),
  )
  expect(final.reservations).toHaveLength(count * 2)
  expect(final.ledgerEntries).toHaveLength(count * 4)
  expect(new Set(final.reservations.map((row) => row.taskId)).size).toBe(count)
  expect(new Set(final.reservations.map((row) => row.usageId)).size).toBe(count)
  for (const row of final.reservations) {
    const order = ctx.s.simulator.executions.get(String(row.executionId))
    expect(order).toBeDefined()
    expect(order?.usageId).toBe(row.usageId)
    expect(row).toMatchObject({
      userId: ctx.user.userId,
      workbench: target.workbench,
      status: 'settled',
      settledAmount: row.unit === 'compute_ms' ? 1200 : 360,
    })
    expect(
      final.ledgerEntries
        .filter((entry) => entry.reservationId === row.id)
        .map((entry) => String(entry.kind))
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(['reserve', 'settle'])
  }
  const replay = await advance(ctx, target, id)
  expect(replay.status, replay.text).toBe(200)
  expect(replay.body).toMatchObject({ run: { runId: id, status: 'succeeded' } })
  expect(await usage(ctx, target)).toEqual(final)
  for (const order of ctx.s.simulator.executions.values())
    expect(ctx.s.simulator.submissionsFor(order.idempotencyKey)).toHaveLength(1)
}

async function denyChanges(page: Page, ctx: Context, id: string) {
  const { s, cy, user } = ctx
  const snapshot = await usage(ctx, cy)
  const history = async () =>
    permissionApiRequest(s.apiBase, cy.workflows + '/runs', { cookie: cy.owner.cookie })
  const initial = await history()
  expect(initial.status).toBe(200)
  expect(initial.body.runs).toHaveLength(1)
  await cy.assign(user, 'viewer')
  const button = page.getByRole('button', { name: '运行已发布版本' })
  const denied = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/runs'))
  await button.click()
  expect((await denied).status()).toBe(403)
  await expect(page.getByTestId('workflows-permission')).toHaveText('只读')
  await expect(button).toHaveCount(0)
  expect((await advance(ctx, cy, id)).status).toBe(403)
  await cy.assign(user, null)
  expect((await advance(ctx, cy, id)).status).toBe(403)
  await page.reload()
  await expect(page.getByTestId('workflows-denied')).toBeVisible()
  expect((await history()).body).toEqual(initial.body)
  expect(await usage(ctx, cy)).toEqual(snapshot)
  expect(s.simulator.executions.size).toBe(2)
}

async function runCanvas(page: Page, ctx: Context) {
  const { ic } = ctx
  const id = await missing(page, ctx, ic)
  await fund(ctx, ic, 10000)
  await price(ctx, ic)
  await resumeRun(page, id)
  await expectRunStatus(page, 'waiting')
  complete(ctx, 2)
  await refreshRun(page, id)
  await expectStepStatus(page, 'node-merge', 'running', 1)
  complete(ctx, 1)
  await refreshRun(page, id)
  await expectRunStatus(page, 'succeeded')
  await settled(ctx, ic, id, 3)
  expect(ctx.s.simulator.executions.size).toBe(5)
}
