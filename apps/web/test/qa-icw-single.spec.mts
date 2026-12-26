import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import {
  bindConfigNodeInUi,
  fillRunItem,
  login,
  openImageWorkflowsPage,
  submitRunAndWait,
} from './support/ic-006-image-workflow-web-flow.mts'

async function singlePage(page: Page, verify: () => Promise<void>) {
  const services = await startImageWorkflowWebServices()
  try {
    page.setDefaultTimeout(12000)
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await login(page, services)
    await openImageWorkflowsPage(page, services)
    const { namespace, simulator, syncTemplate, syncCanvas } = services
    simulator.publish(namespace, 'image-default', {
      parameters: { prompt: { type: 'string', required: true } },
    })
    await bindConfigNodeInUi(page, { ...syncTemplate, ...syncCanvas, templateName: syncTemplate.name })
    await fillRunItem(page, 0, '海岸', { subject: '海岸' })
    await verify()
    expect(
      simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations'),
    ).toHaveLength(1)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
}

test('普通任务可减到一项，明确显示生成份数，重开仍可查归档', async ({ page }) => {
  await singlePage(page, async () => {
    const remove = page.getByTestId('image-workflow-remove-item-1')
    await expect(remove).toBeEnabled()
    await remove.click()
    await expect(page.getByTestId('image-workflow-remove-item-0')).toBeDisabled()
    await expect(page.getByTestId('image-workflow-run-button')).toHaveText('生成 1 张')
    const run = await submitRunAndWait(page)
    expect(run.items).toHaveLength(1)
    expect(run.status).toBe('succeeded')
    await page.reload()
    await expect(page.getByTestId('image-workflow-run-item-registered')).toHaveCount(1)
  })
})

test('规划一张后可审核、修改并只生成一张', async ({ page }) => {
  await singlePage(page, async () => {
    await planOne(page)
    await page.getByRole('button', { name: '规划系列' }).click()
    await page.getByLabel('第 1 张提示词').fill('海岸与日落')
    await expect(page.getByRole('button', { name: '确认生成 1 张' })).toBeEnabled()
    await page.getByTestId('image-workflow-composer').screenshot({ path: '../../.cache/qa-icw-single.png' })
    const run = await submitRunAndWait(page)
    expect(run.items.map((i) => i.prompt)).toEqual(['海岸与日落'])
    expect(run.status).toBe('succeeded')
  })
})

test('用户可明确选择规划并直接生成一张，不连带提交普通输入项', async ({ page }) => {
  await singlePage(page, async () => {
    await planOne(page)
    const direct = page.getByRole('button', { name: '规划并直接生成 1 张' })
    await expect(direct).toBeEnabled()
    const sent = page.waitForResponse((r) => r.url().endsWith('/runs') && r.request().method() === 'POST')
    await direct.click()
    const response = await sent
    expect(response.status()).toBe(202)
    expect(response.request().postDataJSON()).toMatchObject({ items: [{ seriesPrompt: '海岸' }] })
    await expect(page.getByTestId('image-workflow-run-item-registered')).toHaveCount(1)
  })
})

async function planOne(page: Page) {
  await page.getByLabel('文本模型配置键').fill('planner')
  await page.getByLabel('目标张数').fill('1')
  await page.route('**/image-workflows/drafts', (route) =>
    route.fulfill({ json: { drafts: [{ title: '潮汐', prompt: '海岸' }] } }),
  )
}

test('多张系列也可只生成选定的一张，其余审核草稿原样保留', async ({ page }) => {
  await singlePage(page, async () => {
    await page.getByLabel('文本模型配置键').fill('planner')
    await page.getByLabel('目标张数').fill('2')
    const drafts = [
      { title: '潮汐', prompt: '海岸' },
      { title: '云层', prompt: '天空' },
    ]
    await page.route('**/image-workflows/drafts', (route) => route.fulfill({ json: { drafts } }))
    await page.getByRole('button', { name: '规划系列' }).click()
    const chosen = page.getByRole('button', { name: '只生成第 2 张' })
    await expect(chosen).toBeEnabled()
    await chosen.click()
    await expect(page.getByTestId('image-workflow-run-item-prompt')).toHaveText('天空')
    await expect(page.getByLabel('第 1 张提示词')).toHaveValue('海岸')
    await expect(page.getByLabel('第 2 张提示词')).toHaveCount(0)
  })
})
