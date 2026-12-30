import { expect, type Page } from '@playwright/test'
import {
  createProject,
  createSessionAccount,
  permissionApiRequest,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import type { WorkflowWebServices } from './support/sh-005-workflow-web-services.mts'

type Bench = 'ic' | 'cy'

export async function setup(s: WorkflowWebServices) {
  const user = await createSessionAccount(s.apiBase, 'workflow-user@example.test', '工作流成员')
  const manager = await createSessionAccount(s.apiBase, 'workflow-manager@example.test', '剪辑管理员')
  async function admin(path: string, body: unknown, status = 200) {
    const result = await permissionApiRequest(s.apiBase, path, { admin: true, method: 'POST', body })
    expect(result.status, result.text).toBe(status)
    return result.body
  }
  const space = await admin('/v1/admin/role-spaces', { name: '工作流验证空间' }, 201)
  const ws = (space.workspace as { id: string }).id
  const roles = '/v1/workspaces/' + ws + '/roles'
  async function open(workbench: Bench, role: 'admin' | 'member') {
    const { entitlementId } = await admin(roles + '/opening', { workbench, entitlementId: null })
    const assign = (account: SessionAccount, next: string | null) =>
      admin(roles + '/assign', { workbench, entitlementId, userId: account.userId, role: next })
    await assign(user, role)
    if (role === 'member') await assign(manager, 'admin')
    const project = await createProject(s.apiBase, user.cookie, ws, workbench, '工作流验证项目')
    const base = '/v1/workbench/workspaces/' + ws + '/workbenches/' + workbench
    const workflows = base + '/projects/' + project.id + '/workflows'
    const url =
      s.webBase + '/workbench/' + workbench + '/projects/' + project.id + '/workflows?workspaceId=' + ws
    return {
      workbench,
      entitlementId,
      base,
      workflows,
      url,
      assign,
      owner: role === 'admin' ? user : manager,
    }
  }
  const ic = await open('ic', 'admin')
  const cy = await open('cy', 'member')
  return { s, user, ic, cy }
}

export type Context = Awaited<ReturnType<typeof setup>>
export type Target = Context['cy']

export async function visit(page: Page, ctx: Context, target: Target, account = ctx.user) {
  await page.context().clearCookies()
  const split = account.cookie.indexOf('=')
  await page
    .context()
    .addCookies([
      { url: ctx.s.webBase, name: account.cookie.slice(0, split), value: account.cookie.slice(split + 1) },
    ])
  await page.goto(target.url)
  await expect(page.getByTestId('workflow-sample')).toBeVisible()
}

export async function publish(page: Page, ctx: Context, target: Target) {
  await visit(page, ctx, target, target.owner)
  await page.getByRole('button', { name: '发布新工作流' }).click()
  await expect(page.getByText('已发布版本 v1')).toBeVisible()
  if (target.workbench === 'cy') {
    await page.getByRole('button', { name: '发布新版本' }).click()
    await expect(page.getByText('已发布版本 v2')).toBeVisible()
    await visit(page, ctx, target)
    await expect(page.getByText('当前版本 v2')).toBeVisible()
    await expect(page.getByRole('button', { name: '发布新版本' })).toHaveCount(0)
  }
}

const model = 'frame-model-v1'
const terms = [
  { unit: 'provider_fee_micros', estimateAmount: 100 },
  { unit: 'compute_ms', estimateAmount: 50 },
]
export async function fund(ctx: Context, target: Target, limitAmount: number) {
  for (const { unit } of terms) {
    const body = {
      userId: ctx.user.userId,
      model,
      unit,
      limitAmount,
      entitlementId: target.entitlementId,
    }
    const put = (cookie: string) =>
      permissionApiRequest(ctx.s.apiBase, target.base + '/usage/budgets', { method: 'PUT', cookie, body })
    if (target.workbench === 'cy') expect((await put(ctx.user.cookie)).status).toBe(403)
    const result = await put(target.owner.cookie)
    expect(result.status, result.text).toBe(200)
  }
}

export async function price(ctx: Context, target: Target) {
  for (const taskKind of target.workbench === 'cy' ? ['clip_frame', 'clip_sample'] : ['node_frame']) {
    const body = {
      entitlementId: target.entitlementId,
      taskKind,
      operation: 'media.frame',
      model,
      terms: terms.map((term) => ({ ...term, multiplierNumerator: 1, multiplierDenominator: 1 })),
    }
    const post = (cookie: string) =>
      permissionApiRequest(ctx.s.apiBase, target.base + '/usage/pricing-rules', {
        method: 'POST',
        cookie,
        body,
      })
    if (target.workbench === 'cy') expect((await post(ctx.user.cookie)).status).toBe(403)
    const result = await post(target.owner.cookie)
    expect(result.status, result.text).toBe(201)
  }
}

export async function usage(ctx: Context, target: Target, reader = target.owner) {
  const response = await permissionApiRequest(
    ctx.s.apiBase,
    target.base + '/usage/summary?userId=' + ctx.user.userId,
    { cookie: reader.cookie },
  )
  expect(response.status, response.text).toBe(200)
  return response.body as {
    accounts: Record<string, unknown>[]
    reservations: Record<string, unknown>[]
    ledgerEntries: Record<string, unknown>[]
  }
}

export function complete(ctx: Context, count: number) {
  const sim = ctx.s.simulator
  const orders = [...sim.executions.values()].filter((order) => order.status !== 'succeeded')
  expect(orders).toHaveLength(count)
  for (const order of orders) {
    expect(sim.submissionsFor(order.idempotencyKey)).toHaveLength(1)
    sim.complete(order.executionId)
  }
}

export async function advance(ctx: Context, target: Target, id: string) {
  return permissionApiRequest(ctx.s.apiBase, target.workflows + '/runs/' + id + '/advance', {
    cookie: ctx.user.cookie,
    method: 'POST',
  })
}
