import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import {
  bindConfigNodeInUi,
  fillRunItem,
  login,
  openImageWorkflowsPage,
} from './support/ic-006-image-workflow-web-flow.mts'

async function workspace(
  page: Page,
  verify: (helpers: { configure: (text: string) => Promise<void>; calls: () => unknown[] }) => Promise<void>,
) {
  const services = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    page.setDefaultTimeout(12000)
    await login(page, services)
    await openImageWorkflowsPage(page, services)
    const { namespace, simulator, syncTemplate, syncCanvas, workspaceId } = services
    simulator.publish(namespace, 'image-default', {
      parameters: { prompt: { type: 'string', required: true } },
    })
    async function configure(workflow: string) {
      const url =
        services.webBase +
        '/api/workbench/workspaces/' +
        workspaceId +
        '/workbenches/ic/models/system-prompts'
      const response = await page.request.put(url, {
        headers: { Origin: services.webBase },
        data: { workflow, workflowAgent: '', image: '', video: '', text: '' },
      })
      expect(response.status()).toBe(200)
    }
    await configure('晨光 🌅')
    await bindConfigNodeInUi(page, { ...syncTemplate, ...syncCanvas, templateName: syncTemplate.name })
    await fillRunItem(page, 0, '海岸', { subject: '海岸' })
    const calls = () =>
      simulator.requests
        .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
        .map((r) => r.body)
    await verify({ configure, calls })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
}

async function plan(page: Page, direct = false) {
  await page.getByLabel('文本模型配置键').fill('planner')
  await page.getByLabel('目标张数').fill('1')
  await page.route('**/image-workflows/drafts', (route) =>
    route.fulfill({ json: { drafts: [{ title: '潮汐', prompt: '海浪' }] } }),
  )
  await page.getByRole('button', { name: direct ? '规划并直接生成 1 张' : '规划系列' }).click()
}

test('审核区展示实发提示词，修改和过期预览不污染草稿、不派发', async ({ page }) => {
  await workspace(page, async ({ configure, calls }) => {
    await plan(page)
    const draft = page.getByLabel('第 1 张提示词')
    const preview = page.getByRole('region', { name: '最终提示词' })
    await expect(draft).toHaveValue('海浪')
    await expect(preview).toContainText('晨光 🌅 海浪')
    await draft.fill('潮间带')
    await expect(preview).toContainText('晨光 🌅 潮间带')
    await configure('暮色')
    const run = page.getByTestId('image-workflow-run-button')
    await run.click()
    await expect(preview).toContainText('暮色 潮间带')
    await expect(draft).toHaveValue('潮间带')
    expect(calls()).toEqual([])
    await page.getByTestId('image-workflow-composer').screenshot({ path: '../../.cache/qa74/review.png' })
    const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/runs'))
    await run.click()
    expect((await sent).postDataJSON()).toMatchObject({
      items: [{ seriesPrompt: '潮间带' }],
      previewFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
    })
    await expect(page.getByTestId('image-workflow-run-item-registered')).toHaveCount(1)
    expect(calls()).toMatchObject([{ parameters: { prompt: '暮色\n\n潮间带' } }])
  })
})

test('单张已受理但响应丢失，改词后重放沿用原请求与指纹，重开显示实发词', async ({ page }) => {
  await workspace(page, async ({ configure, calls }) => {
    await page.getByTestId('image-workflow-remove-item-1').click()
    const preview = page.getByRole('region', { name: '最终提示词' })
    await expect(preview).toContainText('晨光 🌅 水彩风格的海岸')
    expect(calls()).toEqual([])
    const bodies: string[] = []
    await page.route('**/image-workflows/runs', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      bodies.push(route.request().postData()!)
      const response = await route.fetch({ maxRedirects: 0 })
      if (bodies.length === 1) {
        expect(response.status()).toBe(202)
        return route.abort('failed')
      }
      expect(await response.json()).toMatchObject({ replayed: true })
      return route.fulfill({ response })
    })
    await page.getByTestId('image-workflow-run-button').click()
    const retry = page.getByRole('button', { name: '重试原请求' })
    await expect(retry).toBeEnabled()
    await configure('新配置')
    await expect(preview).toContainText('晨光 🌅 水彩风格的海岸')
    await page.getByTestId('image-workflow-composer').screenshot({ path: '../../.cache/qa74/retry.png' })
    await retry.click()
    await expect(page.getByTestId('image-workflow-run-item-registered')).toHaveCount(1)
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toEqual(bodies[0])
    expect(JSON.parse(bodies[0]!)).toMatchObject({
      previewFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      item: { variables: { subject: '海岸' } },
    })
    await page.reload()
    await expect(page.getByTestId('image-workflow-run-item-prompt')).toHaveText('晨光 🌅 水彩风格的海岸')
    expect(calls()).toMatchObject([{ parameters: { prompt: '晨光 🌅\n\n水彩风格的海岸' } }])
  })
})

test('已配置时直接规划停在最终审核，清空后保留助手默认和原单次生成入口', async ({ page }) => {
  await workspace(page, async ({ configure, calls }) => {
    await plan(page, true)
    await expect(page.getByRole('region', { name: '最终提示词' })).toContainText('晨光 🌅 海浪')
    expect(calls()).toEqual([])
    await configure('  ')
    await page.getByRole('button', { name: '返回变量设置' }).click()
    await page.unroute('**/image-workflows/drafts')
    await page.getByLabel('文本模型配置键').fill('design')
    await page.getByText('工作流助手 · 起草模板').click()
    await page.getByLabel('工作流需求').fill('海岸')
    await page.route('**/image-workflows/drafts', (route) =>
      route.fulfill({ status: 422, json: { message: '合成草稿' } }),
    )
    const design = page.waitForRequest((r) => r.url().endsWith('/drafts'))
    await page.getByRole('button', { name: '起草模板', exact: true }).click()
    expect((await design).postDataJSON()).not.toHaveProperty('systemPrompt')
    await page.unroute('**/image-workflows/drafts')
    const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/runs'))
    await plan(page, true)
    expect((await sent).postDataJSON()).toMatchObject({
      previewFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
    await expect(page.getByTestId('image-workflow-run-item-registered')).toHaveCount(1)
    expect(calls()).toMatchObject([{ parameters: { prompt: '海浪' } }])
  })
})

test('页面预览空系统词后管理员首次配置，提交先刷新确认且不静默派发', async ({ page }) => {
  await workspace(page, async ({ configure, calls }) => {
    await page.getByTestId('image-workflow-remove-item-1').click()
    await configure('  ')
    await fillRunItem(page, 0, '山峦', { subject: '山峦' })
    const preview = page.getByRole('region', { name: '最终提示词' })
    await expect(preview).toContainText('水彩风格的山峦')
    await expect(preview).not.toContainText('晨光')
    await configure('暮色')
    await page.getByTestId('image-workflow-run-button').click()
    await expect(preview).toContainText('暮色 水彩风格的山峦')
    expect(calls()).toEqual([])
    await page.getByTestId('image-workflow-run-button').click()
    await expect(page.getByTestId('image-workflow-run-item-registered')).toHaveCount(1)
    expect(calls()).toMatchObject([{ parameters: { prompt: '暮色\n\n水彩风格的山峦' } }])
  })
})

test('普通输入增加一项后重算全部预览，未生成前不消耗图片额度', async ({ page }) => {
  await workspace(page, async ({ calls }) => {
    await page.getByTestId('image-workflow-remove-item-1').click()
    const preview = page.getByRole('region', { name: '最终提示词' })
    await expect(preview).toContainText('晨光 🌅 水彩风格的海岸')
    await page.getByTestId('image-workflow-add-item').click()
    await expect(preview).toHaveCount(0)
    await fillRunItem(page, 1, '山峦', { subject: '山峦' })
    await expect(preview).toContainText('晨光 🌅 水彩风格的山峦')
    await expect(preview).toContainText('晨光 🌅 水彩风格的海岸')
    expect(calls()).toEqual([])
  })
})

test('系列单选只确认该张最终词，发送后其余裸稿保留', async ({ page }) => {
  await workspace(page, async ({ calls }) => {
    await page.getByLabel('文本模型配置键').fill('planner')
    await page.getByLabel('目标张数').fill('2')
    await page.route('**/image-workflows/drafts', (route) =>
      route.fulfill({
        json: {
          drafts: [
            { title: '潮汐', prompt: '海浪' },
            { title: '云层', prompt: '天空' },
          ],
        },
      }),
    )
    await page.getByRole('button', { name: '规划系列' }).click()
    const preview = page.getByRole('region', { name: '最终提示词' })
    await expect(preview).toContainText('晨光 🌅 天空')
    await page.getByRole('button', { name: '只生成第 2 张' }).click()
    await expect(preview).not.toContainText('海浪')
    await expect(preview).toContainText('晨光 🌅 天空')
    expect(calls()).toEqual([])
    await page.getByRole('button', { name: '确认只生成第 2 张' }).click()
    await expect(page.getByTestId('image-workflow-run-item-registered')).toHaveCount(1)
    await expect(page.getByLabel('第 1 张提示词')).toHaveValue('海浪')
    expect(calls()).toMatchObject([{ parameters: { prompt: '晨光 🌅\n\n天空' } }])
  })
})
