import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startImageWorkflowWebServices,
  type ImageWorkflowWebServices,
} from './support/ic-006-image-workflow-web-services.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { expect, test, type Page } from '@playwright/test'
import {
  preview,
  sendBatch,
} from '../app/workbench/[workbench]/projects/[projectId]/image-workflows/workflow-batch.ts'
import { ImageWorkflowClientError } from '../lib/image-workflow-client.ts'
import {
  login,
  openImageWorkflowsPage,
  bindConfigNodeInUi,
  fillRunItem,
  submitRunAndWait,
  type ApiRun,
} from './support/ic-006-image-workflow-web-flow.mts'

test('IC-006 审核和普通提交都拒绝错绑和空编号回执，重放保留原键和指纹', async () => {
  const original = globalThis.fetch
  const input = { bindingId: 'b', idempotencyKey: 'k', items: [{ label: ' 一 ', variables: {} }] }
  const fingerprint = 'a'.repeat(64)
  const calls: unknown[] = []
  let run = { runId: 'r', bindingId: 'other' }
  globalThis.fetch = async (url, init) => {
    if (url === '/wf/runs/preview')
      return Response.json({
        previewFingerprint: fingerprint,
        acceptsPrompt: true,
        hasSystemPrompt: false,
        items: [{ prompt: '合成样例' }],
      })
    if (typeof init?.body !== 'string') throw new Error('提交必须包含 JSON 请求体')
    calls.push([url, init.method, JSON.parse(init.body)])
    return Response.json({ run, replayed: true })
  }
  try {
    const reviewed = await preview('/wf', input)
    await expect(sendBatch('/wf', input, reviewed)).rejects.toBeInstanceOf(ImageWorkflowClientError)
    run = { runId: ' ', bindingId: 'b' }
    await expect(sendBatch('/wf', input, null)).rejects.toBeInstanceOf(ImageWorkflowClientError)
    run = { runId: 'r', bindingId: 'b' }
    await expect(sendBatch('/wf', input, reviewed)).resolves.toEqual({ run, replayed: true })
    const body = { bindingId: 'b', idempotencyKey: 'k', item: { label: '一', variables: {} } }
    const checked = ['/wf/runs', 'POST', { ...body, previewFingerprint: fingerprint }]
    expect(calls).toEqual([checked, ['/wf/runs', 'POST', body], checked])
  } finally {
    globalThis.fetch = original
  }
})

async function prepareLighthouse(page: Page, services: ImageWorkflowWebServices, blocked: string[]) {
  await blockExternal(page, services.webBase, blocked)
  services.simulator.publish(services.namespace, 'image-default', {
    parameters: { prompt: { type: 'string', required: true } },
  })
  await login(page, services)
  await openImageWorkflowsPage(page, services)
  await bindConfigNodeInUi(page, {
    ...services.syncTemplate,
    ...services.syncCanvas,
    templateName: services.syncTemplate.name,
  })
  await fillRunItem(page, 0, '海岸', { subject: '灯塔' })
}

test('IC-006 规划后人工修改草稿，再逐张提交归档', async ({ page }) => {
  const services = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await prepareLighthouse(page, services, blocked)
    await page.route('**/image-workflows/drafts', async (route) => {
      const body = route.request().postDataJSON() as { variables: unknown }
      expect(body.variables).toEqual({ subject: '灯塔', style: '水彩' })
      await route.fulfill({
        json: {
          drafts: [
            { title: '日出', prompt: '晨雾中的灯塔，水彩远景' },
            { title: '日落', prompt: '余晖下的灯塔，水彩近景' },
          ],
        },
      })
    })
    await expect(page.getByLabel('文本模型配置键')).toBeVisible()
    await page.getByLabel('文本模型配置键').fill('planner')
    await page.getByRole('button', { name: '规划系列' }).click()
    await expect(page.getByLabel('第 2 张提示词')).toBeVisible()
    await page.getByLabel('第 2 张提示词').fill('余晖下的灯塔，水彩近景，海鸥掠过')
    await page.getByTestId('image-workflow-composer').screenshot({ path: '../../.cache/icflow34/review.png' })
    const run = await submitRunAndWait(page)
    expect(run.items.map((i) => i.prompt)).toEqual([
      '晨雾中的灯塔，水彩远景',
      '余晖下的灯塔，水彩近景，海鸥掠过',
    ])
    expect(run.progress.succeeded).toBe(2)
    await page
      .getByTestId('image-workflow-run-detail')
      .screenshot({ path: '../../.cache/icflow34/result.png' })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('IC-006 电商海报模板可审核、保存、绑定，逐字派单并保留负词', async ({ page }) => {
  const services = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    services.simulator.publish(services.namespace, 'image-default', {
      parameters: { prompt: { type: 'string', required: true } },
    })
    await login(page, services)
    await openImageWorkflowsPage(page, services)
    const starter = page.getByRole('button', { name: '电商海报生成' })
    await expect(starter).toBeVisible()
    await starter.click()
    await expect(page.getByRole('textbox', { name: '提示词模板', exact: true })).toHaveValue(
      '为 {{product_name}} 生成一张高端电商海报。\n核心卖点：{{selling_points}}\n活动信息：{{campaign}}\n要求：主体清晰、构图高级、商品有强烈质感，画面适合社交媒体和电商首图。',
    )
    await page.getByLabel('负面提示词').fill('水印、文字变形')
    await page.getByLabel('图片系统提示词').fill('  商业摄影  ')
    await page.getByTestId('image-workflow-composer').screenshot({ path: '../../.cache/icflow34/poster.png' })
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/templates') && r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: '保存为工作台模板' }).click()
    const { template } = (await (await saved).json()) as { template: { templateId: string } }
    await expect(page.getByTestId('image-workflow-template-select')).toHaveValue(template.templateId)
    await bindConfigNodeInUi(page, {
      ...services.syncCanvas,
      templateId: template.templateId,
      templateName: '电商海报生成',
    })
    await fillRunItem(page, 0, '杯子', {
      product_name: '玻璃杯',
      selling_points: '通透\n轻盈',
      campaign: '冬季',
    })
    await fillRunItem(page, 1, '杯子二', { product_name: '瓷杯', selling_points: '质朴', campaign: '春季' })
    const run = await submitRunAndWait(page)
    expect(run.progress.succeeded).toBe(2)
    const bodies = services.simulator.requests
      .filter((r) => r.path === '/v1/models/invocations' && r.method === 'POST')
      .map((r) => (r.body as { parameters: unknown }).parameters)
    expect(bodies).toEqual([
      {
        prompt:
          '商业摄影\n\n为 玻璃杯 生成一张高端电商海报。\n核心卖点：通透\n轻盈\n活动信息：冬季\n要求：主体清晰、构图高级、商品有强烈质感，画面适合社交媒体和电商首图。\n\n避免：水印、文字变形',
      },
      {
        prompt:
          '商业摄影\n\n为 瓷杯 生成一张高端电商海报。\n核心卖点：质朴\n活动信息：春季\n要求：主体清晰、构图高级、商品有强烈质感，画面适合社交媒体和电商首图。\n\n避免：水印、文字变形',
      },
    ])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function setupPlanner(page: Page, services: ImageWorkflowWebServices) {
  const session = await page.request.get(services.webBase + '/api/auth/get-session')
  const { user } = (await session.json()) as { user: { id: string } }
  const cookie = (await page.context().cookies(services.webBase))
    .map((c) => c.name + '=' + c.value)
    .join('; ')
  await configureWebModelBudget(
    services.apiBase,
    { cookie, userId: user.id },
    { workspaceId: services.workspaceId, workbench: 'ic', operation: 'text.generate', model: 'ic-series' },
  )
  seedLProfile(services.simulator, services.namespace, {
    profileKey: 'ic-plan',
    modelId: 'ic-series',
    parameters: {},
  })
  services.simulator.publish(services.namespace, 'image-default', {
    parameters: { prompt: { type: 'string', required: true } },
  })
}

// creative-workflow-workspace.tsx 1750–1775、1892–1911
const seriesBody = `你是多图创作策划助手。请基于工作流信息，为同一主题生成一组互相连贯但画面重点不同的图片生成提示词。

必须只返回 JSON，不要 Markdown。JSON 结构为：{"items":[{"title":"第1张标题","prompt":"完整图片提示词"}]}。

目标张数：6

工作流名称：小红书文章配图组

工作流分类：多图创作

工作流描述：根据文章主题和内容生成多张风格统一的封面、步骤、要点和总结配图。

系列拆分规则：拆成封面图、问题/痛点图、核心步骤图、细节说明图、对比/案例图和总结图；每张图都需要独立完整的图片提示词。

用户输入变量：
- article_topic: 潮汐
- article_content: 涨潮
退潮
- visual_style: 水彩

基础提示词：
为小红书/公众号文章《潮汐》生成系列配图。
文章内容：涨潮
退潮
视觉风格：水彩
要求：画面适合移动端阅读，主题连贯，每张图表达一个清晰信息点。

要求：每条 prompt 必须可以独立用于图片生成；保持统一主题、统一风格和连续叙事；避免重复构图；不要包含解释文字。`

test('IC-006 文章配图先走预算文本规划，完整消息无额外系统词，未审核不发图', async ({ page }) => {
  const services = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await login(page, services)
    await setupPlanner(page, services)
    await openImageWorkflowsPage(page, services)
    await page.getByRole('button', { name: '小红书文章配图组' }).click()
    await expect(page.getByRole('textbox', { name: '提示词模板', exact: true })).toHaveValue(
      '为小红书/公众号文章《{{article_topic}}》生成系列配图。\n文章内容：{{article_content}}\n视觉风格：{{visual_style}}\n要求：画面适合移动端阅读，主题连贯，每张图表达一个清晰信息点。',
    )
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/templates') && r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: '保存为工作台模板' }).click()
    const { template } = (await (await saved).json()) as { template: { templateId: string } }
    await expect(page.getByTestId('image-workflow-template-select')).toHaveValue(template.templateId)
    await bindConfigNodeInUi(page, {
      ...services.syncCanvas,
      templateId: template.templateId,
      templateName: '小红书文章配图组',
    })
    await fillRunItem(page, 0, '海岸', {
      article_topic: '潮汐',
      article_content: '涨潮\n退潮',
      visual_style: '水彩',
    })
    await page.getByLabel('文本模型配置键').fill('ic-plan')
    await expect(page.getByTestId('image-workflow-run-button')).toHaveCount(0)
    await page.getByTestId('image-workflow-composer').screenshot({ path: '../../.cache/icflow34/series.png' })
    const response = page.waitForResponse((r) => r.url().endsWith('/drafts'))
    await page.getByRole('button', { name: '规划系列' }).click()
    expect((await response).status()).toBe(200)
    await expect(page.getByLabel('第 1 张提示词')).toHaveValue('synthetic:ic-series:v1')
    expect(
      services.simulator.requests
        .filter((r) => r.path === '/v1/models/invocations' && r.method === 'POST')
        .map((r) => (r.body as { input: unknown }).input),
    ).toEqual([
      {
        messages: [
          {
            role: 'user',
            content: seriesBody,
          },
        ],
      },
    ])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('IC-006 免审核仅在规划张数匹配时逐张派单并回填归档版本', async ({ page }) => {
  const services = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await prepareLighthouse(page, services, blocked)
    const drafts = [
      { title: '晨', prompt: '晨光中的灯塔' },
      { title: '晚', prompt: '晚霞中的灯塔' },
    ]
    await page.route('**/image-workflows/drafts', (route) => route.fulfill({ json: { drafts } }))
    const calls = () =>
      services.simulator.requests.filter((r) => r.path === '/v1/models/invocations' && r.method === 'POST')
    await page.getByLabel('文本模型配置键').fill('planner')
    await page.getByLabel('目标张数').fill('3')
    const review = page.getByLabel('生成前审核提示词')
    await review.uncheck()
    await page.getByRole('button', { name: '规划并直接生成 3 张' }).click()
    await expect(page.getByLabel('第 2 张提示词')).toHaveValue(drafts[1]!.prompt)
    expect(calls()).toHaveLength(0)
    await page.getByRole('button', { name: '返回变量设置' }).click()
    await expect(review).toBeChecked()
    await page.getByLabel('目标张数').fill('2')
    await review.uncheck()
    const pending = page.waitForResponse(
      (r) => r.url().endsWith('/image-workflows/runs') && r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: '规划并直接生成 2 张' }).click()
    const response = await pending
    expect(response.status()).toBe(202)
    const { run } = (await response.json()) as { run: ApiRun }
    expect(run.progress.succeeded).toBe(2)
    expect(run.items.map((i) => i.prompt)).toEqual(drafts.map((d) => d.prompt))
    const versions = run.items.flatMap((i) => i.result!.registered.map((e) => e.version.versionId))
    expect(versions).toHaveLength(2)
    expect(new Set(versions).size).toBe(2)
    const detail = page.getByTestId('image-workflow-run-detail')
    await expect(detail).toHaveAttribute('data-run-id', run.runId)
    for (const item of run.items) await expect(detail).toContainText(item.result!.registered[0]!.assetId)
    expect(calls()).toHaveLength(2)
    expect(blocked).toEqual([])
    await detail.screenshot({ path: test.info().outputPath('direct.png') })
  } finally {
    await services.close()
  }
})
