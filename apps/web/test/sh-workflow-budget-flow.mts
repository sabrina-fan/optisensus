import type { WorkflowRun } from '../lib/workflow-types.ts'
import { expect, test, type Page, type Request } from '@playwright/test'
import { permissionApiRequest, createSessionAccount, createProject } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import {
  expectRunStatus,
  expectStepStatus,
  refreshRun,
  resumeRun,
  decideStep,
} from './support/sh-005-workflow-web-flow.mts'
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
  const project = await createProject(s.apiBase, user.cookie, space, wb, '创作项目')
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
  const workflows = `/v1/workbench/workspaces/${space}/workbenches/${wb}/projects/${project.id}/workflows`
  return { s, wb, user, manager, assign, summary, space, workflows, version: 1, executions: 0 }
}
export type Fixture = Awaited<ReturnType<typeof fixture>>
async function home(p: Page, f: Fixture, manager = false) {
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
  return expectBudgetFailure(member, f, 'BUDGET_ACCOUNT_MISSING')
}

const recovery = {
  BUDGET_ACCOUNT_MISSING:
    '请先由工作台管理员为运行人配置预算账户并核对任务定价，再点击「仅恢复未完成步骤」。',
  PRICING_RULE_MISSING: '请先由工作台管理员配置任务定价，再点击「仅恢复未完成步骤」。',
  BUDGET_EXCEEDED: '请由工作台管理员核对可用额度。预算充足后，点击「仅恢复未完成步骤」。',
}
const reasons = {
  BUDGET_ACCOUNT_MISSING: '用户预算账户未配置',
  PRICING_RULE_MISSING: '任务定价或结算规则未配置',
  BUDGET_EXCEEDED: '用户预算不足，暂停提交',
}
type BudgetTarget = Pick<Fixture, 's' | 'wb' | 'workflows' | 'version' | 'executions' | 'summary'>

const firstSteps = {
  ic: ['node-source', '取源片首帧节点'],
  cy: ['draft-preview', '生成剪辑预览'],
  jm: ['segment-1', '生成第 1 段尾帧'],
} as const

async function budgetPost(page: Page, f: BudgetTarget, id?: string) {
  const writes: Request[] = []
  const collect = (request: Request) => {
    if (request.method() !== 'GET' && request.url().includes('/workflows/')) writes.push(request)
  }
  page.on('request', collect)
  try {
    if (id) await resumeRun(page, id)
    else await page.getByRole('button', { name: '运行已发布版本', exact: true }).click()
    await expectRunStatus(page, 'failed')
    expect(writes).toHaveLength(1)
    const request = writes[0]!
    expect(request.method()).toBe('POST')
    const response = await request.response()
    if (!response) throw Error('工作流请求未收到响应')
    expect(response.status()).toBe(id ? 200 : 201)
    const { run } = (await response.json()) as { run: WorkflowRun }
    const base = f.s.webBase + f.workflows.replace('/v1/', '/api/') + '/'
    expect(request.url()).toBe(base + (id ? 'runs/' + id + '/resume' : run.workflowId + '/runs'))
    expect(run).toMatchObject({ workbench: f.wb, status: 'failed', workflowVersion: f.version })
    if (id) expect(run.runId).toBe(id)
    expect(run.runId).toBeTruthy()
    await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', run.runId)
    return run
  } finally {
    page.off('request', collect)
  }
}

export async function expectBudgetFailure(
  page: Page,
  f: BudgetTarget,
  code: keyof typeof recovery,
  id?: string,
) {
  const run = await budgetPost(page, f, id)
  const [stepId, title] = firstSteps[f.wb]
  const failed = run.steps.filter((step) => step.status === 'failed')
  expect(failed.map((step) => step.stepId)).toEqual(f.wb === 'ic' ? ['node-source', 'node-style'] : [stepId])
  for (const step of failed) expect(step.error).toMatchObject({ code, message: reasons[code] })
  const banner = page.getByTestId('workflow-run').getByTestId('workflow-failure-banner')
  await expect(banner.getByText('下一步 · 检查「' + title + '」', { exact: true })).toBeVisible()
  await expect(banner.getByText(recovery[code], { exact: true })).toBeVisible()
  await banner.screenshot({ path: test.info().outputPath(f.wb + '-' + code + '-hint.png') })
  await expectStepStatus(page, stepId, 'failed')
  const step = page.getByTestId('workflow-steps').getByTestId('workflow-step-' + stepId)
  const button = step.getByRole('button', { name: '查看' + title + '的步骤详情', exact: true })
  await button.press('Enter')
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  const reason = dialog.getByTestId('workflow-step-error-' + stepId)
  await expect(reason).toBeVisible()
  await expect(reason).toHaveText('失败原因：' + code + ' · ' + reasons[code])
  await page.screenshot({ path: test.info().outputPath(f.wb + '-' + code + '.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  expect(f.s.simulator.executions.size).toBe(f.executions)
  const summary = await f.summary()
  expect(summary).toMatchObject({ reservations: [], ledgerEntries: [] })
  if (!id) expect(summary.accounts).toEqual([])
  return run.runId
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
