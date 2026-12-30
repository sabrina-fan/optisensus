import { expect, test, type Page } from '@playwright/test'
import { setup, visit, type Context } from './sh-workflow-run-fixture.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'

const panel = (page: Page) => page.locator('#workflow-published')
const run = (page: Page) => panel(page).getByRole('button', { name: '运行已发布版本' })
const field = (page: Page) => panel(page).getByLabel('步骤与节点映射（JSON）')

async function saveCycle(page: Page) {
  const valid = await field(page).inputValue()
  const cyclic = JSON.parse(valid) as { steps: { dependsOn: string[] }[] }
  cyclic.steps[0]!.dependsOn = ['node-merge']
  await panel(page).getByLabel('工作流名称').fill('画布节点样例-cycle')
  await field(page).fill(JSON.stringify(cyclic))
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/workflows'))
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    (url) => url.origin === new URL(page.url()).origin && url.pathname.endsWith('/workflows'),
    async (route) => {
      await pending
      await route.continue()
    },
    { times: 1 },
  )
  const publish = panel(page).getByRole('button', { name: '发布新工作流' })
  try {
    await publish.click()
    await expect(publish).toBeDisabled()
    await publish.evaluate((button: HTMLButtonElement) => button.click())
  } finally {
    release()
  }
  const response = await saved
  expect(response.status()).toBe(201)
  expect(await response.json()).toMatchObject({ workflow: { latestVersion: 1, runnable: false } })
  await expect(panel(page).getByRole('status')).toBeVisible()
  await panel(page).screenshot({ path: test.info().outputPath('saved.png') })
  await expect(panel(page).getByRole('status')).toHaveText('已保存版本 v1，当前不可运行。请检查步骤与依赖。')
  await expect(run(page)).toHaveCount(0)
  await page.reload()
  await expect(panel(page)).toContainText('当前版本 v1 · 不可运行')
  const picker = panel(page).getByLabel('选择工作流')
  const id = await picker.inputValue()
  await picker.selectOption('')
  await expect(panel(page).getByLabel('工作流名称')).toBeVisible()
  await picker.selectOption(id)
  await expect(panel(page)).toContainText('当前版本 v1 · 不可运行')
  await expect(field(page)).toBeEditable()
  expect(JSON.parse(await field(page).inputValue())).toEqual(cyclic)
  await expect(run(page)).toHaveCount(0)
  return { valid, cyclic }
}

async function revise(page: Page, ctx: Context) {
  const { valid, cyclic } = await saveCycle(page)
  const publish = panel(page).getByRole('button', { name: '发布新版本' })
  await field(page).fill(valid)
  await publish.click()
  await expect(panel(page).getByRole('status')).toHaveText('已发布版本 v2')
  await expect(run(page)).toBeEnabled()
  await visit(page, ctx, ctx.ic, ctx.cy.owner)
  await expect(panel(page)).toContainText('当前版本 v2')
  await expect(field(page)).toHaveCount(0)
  await expect(publish).toHaveCount(0)
  await run(page).click()
  const history = page.getByTestId('workflow-run')
  await expect(history).toContainText('定义 v2')
  const id = await history.getAttribute('data-run-id')
  expect(id).toBeTruthy()
  await visit(page, ctx, ctx.ic)
  await field(page).fill(JSON.stringify(cyclic))
  await publish.click()
  await expect(panel(page).getByRole('status')).toContainText('已保存版本 v3，当前不可运行')
  await expect(run(page)).toHaveCount(0)
  await page.reload()
  await expect(panel(page)).toContainText('当前版本 v3 · 不可运行')
  await expect(history).toHaveAttribute('data-run-id', id!)
  await expect(history).toContainText('定义 v2')
  await panel(page).screenshot({ path: test.info().outputPath('reopened.png') })
  await visit(page, ctx, ctx.ic, ctx.cy.owner)
  await expect(panel(page).locator('option')).toHaveText(['暂无已发布的工作流'])
  await expect(field(page)).toHaveCount(0)
  await expect(run(page)).toHaveCount(0)
  await expect(history).toHaveAttribute('data-run-id', id!)
  await expect(history).toContainText('定义 v2')
}

test('SH-005 循环定义可编辑，修复发布后再失效不回退，历史可回读', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const ctx = await setup(s)
    await ctx.ic.assign(ctx.cy.owner, 'member')
    const writes: string[] = []
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname
      if (req.method() === 'POST' && path.includes('/workflows')) writes.push(path.split('/').at(-1)!)
    })
    await visit(page, ctx, ctx.ic)
    await revise(page, ctx)
    expect(writes).toEqual(['workflows', 'versions', 'runs', 'versions'])
    expect(s.simulator.executions.size).toBe(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('SH-005 成员兼容无状态旧响应，拒绝失效版本和迟到的旧详情', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const ctx = await setup(s)
    const base = s.webBase + ctx.cy.workflows.replace('/v1/', '/api/')
    const old = { workflowId: 'previous', latestVersion: 1, name: '旧版工作流' }
    const current = { ...old, latestVersion: 2, runnable: true }
    const invalid = { ...old, latestVersion: 3, runnable: false }
    let entries: (typeof old)[] = [old]
    let detail = old
    let reads = 0
    await page.route(base, (route) => route.fulfill({ json: { workflows: entries } }))
    await page.route(base + '/previous', (route) => {
      reads++
      return route.fulfill({ json: { workflow: { ...detail, definition: { inputs: [] } } } })
    })
    await visit(page, ctx, ctx.cy)
    await expect(run(page)).toBeEnabled()
    await expect(field(page)).toHaveCount(0)
    entries = [current]
    await page.reload()
    await expect(panel(page).getByRole('alert')).toContainText('工作流版本已变化')
    await expect(run(page)).toHaveCount(0)
    detail = invalid
    await page.reload()
    await expect(panel(page).getByRole('alert')).toContainText('当前版本不可运行')
    await expect(run(page)).toHaveCount(0)
    entries = [old, invalid]
    await page.reload()
    await expect(panel(page).locator('option')).toHaveText(['暂无已发布的工作流'])
    expect(reads).toBe(3)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
