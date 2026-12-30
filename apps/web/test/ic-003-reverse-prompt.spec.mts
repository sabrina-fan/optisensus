import { openingIdFor } from '../../api/test/support/permissions-http-flow.mts'
import { configureTestModelBudget } from '../../api/test/support/model-budget-test-api.mts'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { login, withAssistant, type Harness, observePosts } from './support/qa-ica-browser.mts'
import { button, graph, save } from './support/ic-002-board-tools.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { canvasDocumentOf } from '../../api/test/support/depth-http-fixture-data.mts'
import { canvasBase } from '../../api/test/support/canvas-assistant-http.mts'
import { modelRequests } from '../../api/test/support/script-video-http-model-helpers.mts'

test.use({ trace: 'off', video: 'off', actionTimeout: 7500, viewport: { width: 1440, height: 900 } })

const profileKey = 'board-vision'
const modelId = 'synthetic-vision'
async function setup(page: Page, h: Harness, origin: string, budget: boolean) {
  const sc = await h.scenario('image-reverse')
  const { group, project } = sc
  const bytes = await readFile('public/ic-003/fixtures/mask-sample.png')
  const image = await h.uploadMedia(sc, {
    bytes,
    fileName: 'sample.png',
    contentType: 'image/png',
    category: 'image',
  })
  const assetReference = { assetId: image.asset.id, versionId: image.version.versionId }
  const sim = h.modelSimulator
  seedLProfile(sim, group.namespace, {
    profileKey,
    modelId,
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  seedLProfile(sim, group.namespace, {
    profileKey: 'only-text',
    modelId: 'other',
    capabilities: ['text.generate'],
  })
  if (budget)
    await configureTestModelBudget(h.base, group.account, {
      entitlementId: openingIdFor(group.namespace),
      workspaceId: group.workspaceId,
      workbench: 'ic',
      operation: 'text.generate',
      model: modelId,
    })
  const node = {
    id: 'scene',
    type: 'image',
    position: { x: 150, y: 160 },
    title: '海岸',
    width: 288,
    height: 232,
    metadata: {
      assetReference,
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,' + bytes.toString('base64'),
    },
  }
  const doc = canvasDocumentOf({ nodes: [node], media: [] })
  const cookie = group.account.cookie
  const created = await h
    .context()
    .client.request(canvasBase(group), { cookie, method: 'POST', body: { name: '授权反推', document: doc } })
  expect(created.status).toBe(201)
  await login(page, origin, cookie)
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
  await graph(page, 1, 0)
  return { project, group, assetReference, sim }
}
for (const budget of [false, true])
  test(`IC-003 ${budget ? '已设置预算' : '无预算'}反推手动选择授权看图档案，查单不重复，保存相连结果`, async ({
    page,
  }) => {
    await withAssistant(page, async (h, origin) => {
      const { project, assetReference, sim } = await setup(page, h, origin, budget)
      const calls = observePosts(page, '/models/vision')
      const reads = observePosts(page, '/models/vision/recover')
      await page.getByTestId('board-node').first().press('Shift+F10')
      await button(page, '反推提示词').click()
      await graph(page, 3, 2)
      const id = await page.getByTestId('board-node').last().getAttribute('data-node')
      await save(page)
      await graph(page, 3, 2)
      await button(page, '节点工具').click()
      const panel = page.getByTestId('canvas-node-generation')
      await panel.getByLabel('生成节点').selectOption(id!)
      await expect(panel.getByRole('button', { name: '提交生成' })).toBeDisabled()
      await panel.getByLabel('图片授权项目').selectOption(project.id)
      await panel.getByLabel('模型档案').selectOption(profileKey)
      await expect(panel.getByLabel('模型档案').locator('option[value=only-text]')).toHaveCount(0)
      expect(modelRequests(sim)).toHaveLength(0)
      await button(page, '提交生成').click()
      await expect(panel).toContainText('synthetic:' + modelId + ':v1')
      expect(calls[0]).toMatchObject({ profileKey, purpose: 'text.generate', references: [assetReference] })
      await button(page, '查询原单').click()
      await expect(button(page, '保存为相连节点')).toBeEnabled()
      await panel.screenshot({ path: test.info().outputPath('result.png') })
      await button(page, '保存为相连节点').click()
      await graph(page, 4, 3)
      await page.reload()
      await graph(page, 4, 3)
      await expect(page.getByTestId('board-node').last()).toContainText('synthetic:' + modelId + ':v1')
      expect(calls).toHaveLength(1)
      expect(reads).toEqual([calls[0], calls[0]])
      expect(modelRequests(sim)).toHaveLength(1)
    })
  })
