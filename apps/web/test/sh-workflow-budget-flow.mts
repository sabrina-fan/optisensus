import { expect, type Page } from '@playwright/test'
import { permissionApiRequest, createSessionAccount, createProject } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { expectRunStatus, refreshRun, decideStep } from './support/sh-005-workflow-web-flow.mts'
import type { WorkflowWebServices } from './support/sh-005-workflow-web-services.mts'

export const recipes = {
  ic: ['node_frame'],
  cy: ['clip_frame', 'clip_sample'],
  jm: ['narration_tail_frame', 'narration_compose'],
} as const
type Wb = keyof typeof recipes
export async function fixture(s: WorkflowWebServices, wb: Wb) {
  const user = await createSessionAccount(s.apiBase, wb + '-creator@example.test', '合成作者')
  const manager = await createSessionAccount(s.apiBase, wb + '-manager@example.test', '合成管理员')
  const admin = async (path: string, body: unknown, status = 200) => {
    const r = await permissionApiRequest(s.apiBase, path, { admin: true, method: 'POST', body })
    expect(r.status).toBe(status)
    return r.body
  }
  const { workspace } = await admin('/v1/admin/role-spaces', { name: wb + ' 试用空间' }, 201)
  const space = (workspace as { id: string }).id
  const roles = '/v1/workspaces/' + space + '/roles'
  const { entitlementId } = await admin(roles + '/opening', { workbench: wb, entitlementId: null })
  const assign = (userId: string, role: string | null) =>
    admin(roles + '/assign', { workbench: wb, entitlementId, userId, role })
  await assign(manager.userId, 'admin')
  await assign(user.userId, 'member')
  await createProject(s.apiBase, user.cookie, space, wb, '创作项目')
  const summary = async () => {
    const r = await permissionApiRequest(
      s.apiBase,
      '/v1/workbench/workspaces/' + space + '/workbenches/' + wb + '/usage/summary',
      { cookie: user.cookie },
    )
    expect(r.status).toBe(200)
    return r.body as {
      accounts: Record<string, unknown>[]
      reservations: Record<string, unknown>[]
      ledgerEntries: unknown[]
    }
  }
  return { s, wb, user, manager, assign, summary, space }
}
export type Fixture = Awaited<ReturnType<typeof fixture>>
export async function home(p: Page, f: Fixture, manager = false) {
  await login(p, f.s.webBase, manager ? f.manager.cookie : f.user.cookie)
  await p.goto(f.s.webBase + '/workbench')
  return p.locator('[data-testid=workbench-link][data-workbench=' + f.wb + ']')
}
export async function selectMember(p: Page, f: Fixture) {
  const tile = await home(p, f, true)
  await tile.getByRole('link', { name: '成员管理' }).click()
  await p.getByText('工作流预算与定价', { exact: true }).click()
  await p.getByLabel('运行成员').selectOption(f.user.userId)
}
export async function missing(manager: Page, member: Page, f: Fixture) {
  for (const page of [manager, member]) {
    const tile = await home(page, f, page === manager)
    if (page === member) await expect(tile.getByText('成员管理')).toHaveCount(0)
    await tile.locator('a').first().click()
    await page.getByTestId('detail-workflow-link').click()
    if (page === manager) {
      await page.getByRole('button', { name: '发布新工作流' }).click()
      await expect(page.getByText('已发布版本 v1')).toBeVisible()
    }
  }
  await member.getByRole('button', { name: '运行已发布版本' }).click()
  await expectRunStatus(member, 'failed')
  const run = member.getByTestId('workflow-run')
  await expect(run).toContainText('BUDGET_ACCOUNT_MISSING')
  const id = await run.getAttribute('data-run-id')
  expect(id).toBeTruthy()
  return id!
}
export async function openBoth(p: Page) {
  for (const [field, button, amount] of [
    ['费用上限（人民币元）', '开通费用账户', '3.256800'],
    ['计算时长上限（毫秒）', '开通计算时长账户', '10000'],
  ] as const) {
    await p.getByLabel(field).fill(amount)
    await p.getByRole('button', { name: button }).click()
    await p.getByRole('button', { name: '确认开通' }).click()
    await expect(p.getByRole('status')).toContainText(amount)
  }
}
export async function price(p: Page, task: string, version = 1, amount = '0.000100') {
  await p.getByLabel('任务类型').selectOption(task)
  await p.getByLabel('每次预留（人民币元）').fill(amount)
  await p.getByLabel('每次预留（毫秒）').fill('50')
  await p.getByRole('button', { name: '发布本台定价' }).click()
  await expect(p.getByText(/影响本台所有/)).toBeVisible()
  await p.getByRole('button', { name: '确认发布' }).evaluate((b: HTMLButtonElement) => {
    b.click()
    b.click()
  })
  await expect(p.getByRole('status')).toContainText('已发布本台定价 v' + version)
  await expect(p.getByRole('status')).toContainText(amount + ' 元')
}
export async function finish(p: Page, f: Fixture, id: string) {
  const sim = f.s.simulator
  const groups = { ic: [2, 1], cy: [1, 1], jm: [1, 1, 1, 1] }[f.wb]
  for (const [i, n] of groups.entries()) {
    await expectRunStatus(p, 'waiting')
    const orders = [...sim.executions.values()].filter((row) => row.status !== 'succeeded')
    expect(orders).toHaveLength(n)
    for (const order of orders) {
      expect(sim.submissionsFor(order.idempotencyKey).length).toBe(1)
      sim.complete(order.executionId)
    }
    await refreshRun(p, id)
    if (i === groups.length - 2 && f.wb !== 'ic') {
      await expectRunStatus(p, 'waiting_confirmation')
      await decideStep(p, id, f.wb === 'cy' ? 'approval-gate' : 'review-gate', 'approve')
    }
  }
  await expectRunStatus(p, 'succeeded')
  await expect(p.getByTestId('workflow-run')).toHaveAttribute('data-run-id', id)
  const count = groups.reduce((a, b) => a + b, 0)
  expect(sim.executions.size).toBe(count)
  const summary = await f.summary()
  expect(summary.reservations).toHaveLength(count * 2)
  expect(summary.ledgerEntries).toHaveLength(count * 4)
  for (const r of summary.reservations) {
    expect(r).toMatchObject({
      userId: f.user.userId,
      workbench: f.wb,
      status: 'settled',
      estimatedAmount: r.unit === 'compute_ms' ? 50 : 100,
      settledAmount: r.unit === 'compute_ms' ? 1200 : 360,
    })
  }
}
