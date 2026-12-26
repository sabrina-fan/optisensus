import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import {
  login,
  openImageWorkflowsPage,
  bindConfigNodeInUi,
  fillRunItem,
} from './support/ic-006-image-workflow-web-flow.mts'

test('默认先审核，用户明确选定直接生成才提交两张系列', async ({ page }) => {
  await withWorkspace(page, async (services) => {
    services.simulator.publish(services.namespace, 'image-default', {
      parameters: { prompt: { type: 'string', required: true } },
    })
    await bindConfigNodeInUi(page, {
      ...services.syncTemplate,
      ...services.syncCanvas,
      templateName: services.syncTemplate.name,
    })
    await fillRunItem(page, 0, '海岸', { subject: '灯塔' })
    await page.getByLabel('文本模型配置键').fill('planner')
    await page.getByLabel('目标张数').fill('2')
    await page.route('**/image-workflows/drafts', async (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        count: 2,
        profileKey: 'planner',
        variables: { subject: '灯塔', style: '水彩' },
      })
      await route.fulfill({
        json: {
          drafts: [
            { title: '日出', prompt: '海岸的清晨' },
            { title: '日落', prompt: '暮色' },
          ],
        },
      })
    })
    const review = page.getByRole('checkbox', { name: '生成前审核提示词' })
    await expect(review).toBeChecked()
    await review.uncheck()
    await page
      .getByLabel('文本模型配置键')
      .locator('../..')
      .screenshot({ path: '../../.cache/qa-icw-series.png' })
    const run = page.waitForResponse((r) => r.url().endsWith('/runs') && r.request().method() === 'POST')
    await page.getByRole('button', { name: '规划并直接生成 2 张' }).click()
    expect((await run).status()).toBe(202)
    await expect(review).toBeChecked()
    expect(
      services.simulator.requests
        .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
        .map((r) => (r.body as { parameters: unknown }).parameters),
    ).toEqual([{ prompt: '海岸的清晨' }, { prompt: '暮色' }])
  })
})

test('用户选择项目图片与专用词后才附加到助手起草请求', async ({ page }) => {
  await withWorkspace(page, async () => {
    await page.route('**/projects/*/assets', (route) =>
      route.fulfill({
        json: {
          assets: [
            {
              id: 'asset',
              name: '合成像素',
              status: 'active',
              currentVersion: { versionId: 'pixel', contentType: 'image/png' },
            },
          ],
        },
      }),
    )
    await page.route('**/image-workflows/drafts', (route) =>
      route.fulfill({ status: 422, json: { message: '合成无效草稿' } }),
    )
    await page.getByLabel('文本模型配置键').fill('design')
    await page.getByText('工作流助手 · 起草模板').click()
    await page.getByLabel('工作流需求').fill('海岸')
    await page.getByLabel('助手专用词').fill('  保留\n 空格 ')
    await page.getByRole('button', { name: '选择项目参考图' }).click()
    await page.getByLabel('合成像素').check()
    await page
      .locator('details')
      .filter({ hasText: '工作流助手 · 起草模板' })
      .screenshot({ path: '../../.cache/qa-icw-design.png' })
    const sent = page.waitForRequest((r) => r.url().endsWith('/drafts'))
    await page.getByRole('button', { name: '起草模板', exact: true }).click()
    expect((await sent).postDataJSON()).toMatchObject({
      profileKey: 'design',
      prompt: '海岸',
      systemPrompt: '  保留\n 空格 ',
      references: [{ assetId: 'asset', versionId: 'pixel' }],
    })
  })
})

async function withWorkspace(
  page: Page,
  run: (services: Awaited<ReturnType<typeof startImageWorkflowWebServices>>) => Promise<void>,
) {
  const services = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    page.setDefaultTimeout(10000)
    await login(page, services)
    await openImageWorkflowsPage(page, services)
    await run(services)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
}

test('直接生成授权仅用于当次，规划失败重试与返回不足均停在审核', async ({ page }) => {
  await withWorkspace(page, async (services) => {
    await bindConfigNodeInUi(page, {
      ...services.syncTemplate,
      ...services.syncCanvas,
      templateName: services.syncTemplate.name,
    })
    await fillRunItem(page, 0, '海风', { subject: '海风' })
    await page.getByLabel('文本模型配置键').fill('planner')
    const review = page.getByRole('checkbox', { name: '生成前审核提示词' })
    const count = page.getByLabel('目标张数')
    await count.fill('1')
    await expect(review).toBeDisabled()
    await count.fill('20')
    await review.uncheck()
    const plans: string[] = []
    const runs: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/runs')) runs.push(r.url())
    })
    await page.route('**/image-workflows/drafts', async (route) => {
      const body = route.request().postDataJSON() as { idempotencyKey: string }
      plans.push(body.idempotencyKey)
      if (plans.length === 1) await route.fulfill({ status: 503, json: { message: '暂不可用' } })
      else
        await route.fulfill({
          json: {
            drafts: [
              { title: '海风', prompt: '远景' },
              { title: '潮汐', prompt: '近景' },
            ],
          },
        })
    })
    const submit = page.getByRole('button', { name: '规划并直接生成 20 张' })
    await submit.click()
    await expect(review).toBeEnabled()
    await expect(review).toBeChecked()
    await review.uncheck()
    await submit.click()
    await expect(page.getByLabel('第 2 张提示词')).toHaveValue('近景')
    expect(plans).toHaveLength(2)
    expect(plans[1]).toBe(plans[0])
    expect(runs).toEqual([])
  })
})
