import { test, expect } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startAssistantWebServices } from './support/ic-010-assistant-services.mts'
import { loginAssistantOwner, openAssistantLab } from './support/ic-010-assistant-web-flow.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { canvasDoc } from '../../api/test/support/canvas-assistant-http.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'

async function prepare(s: Awaited<ReturnType<typeof startAssistantWebServices>>) {
  const modelId = 'canvas-media-info'
  seedLProfile(s.simulator, s.namespace, { modelId, profileKey: 'media-info' })
  seedLProfile(s.simulator, s.namespace, {
    modelId: 'local-video',
    profileKey: 'movie',
    purpose: 'media.generate',
    capabilities: ['media.generate', 'generation.video'],
    parameters: {
      durationSec: { type: 'integer', default: 5, min: 2, max: 10 },
      generateAudio: { type: 'boolean', default: true },
    },
    generation: {
      kinds: ['video'],
      aspectRatios: ['16:9'],
      resolutions: ['720p'],
      maxCount: 1,
      referenceRoles: [],
      maxReferences: 0,
      workflows: [],
    },
  })
  await configureWebModelBudget(
    s.apiBase,
    { cookie: s.ownerCookie, userId: s.ownerUserId },
    { workspaceId: s.workspaceId, workbench: 'ic', operation: 'text.generate', model: modelId },
  )
  const document = canvasDoc()
  document.nodes.push({
    ...document.nodes[0]!,
    id: 'sample',
    title: '合成视频',
    type: 'video',
    ports: [],
    metadata: {},
  })
  const res = await fetch(
    s.apiBase + '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/ic/canvases',
    {
      method: 'POST',
      headers: { cookie: s.ownerCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: '只读查询', document }),
    },
  )
  expect(res.status).toBe(201)
}

test('IC-010 普通助手可授权查生成档案和两个任务别名，仅读取不生成', async ({ page }) => {
  const s = await startAssistantWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await prepare(s)
    await loginAssistantOwner(page, s)
    await openAssistantLab(page, s)
    const field = (id: string) => page.getByTestId(id)
    await page.getByText('节点与连线', { exact: true }).click()
    await expect(field('canvas-node-sample')).toBeVisible()
    await field('canvas-node-sample').screenshot({ path: '../../.cache/ic-010-query-node.png' })
    const queries = ['get_generation_config', 'get_generation_task', 'get_media_task_status']
    for (const name of queries) {
      const input = field('grant-tool-' + name)
      await expect(input).toBeVisible()
      await expect(input).not.toBeChecked()
      await input.check()
    }
    await field('grant-tool-get_canvas_summary').uncheck()
    await field('grant-node-sample').check()
    await field('grant-node-text-1').check()
    await field('grant-create').click()
    const grant = await field('grant-token').getAttribute('data-grant-id')
    await field('grant-select').selectOption(grant!)
    await field('model-profile-select').selectOption('media-info')
    await expect(field('turn-scope')).toHaveValue('read')
    const references = page.getByRole('group', { name: '本轮引用节点' })
    await expect(references.getByRole('checkbox', { name: '合成视频' })).toBeVisible()
    await expect(references.getByRole('checkbox', { name: '合成笔记' })).toHaveCount(0)
    await page
      .getByRole('group', { name: '本轮引用节点' })
      .getByRole('checkbox', { name: '合成视频' })
      .check()
    await field('assistant-message').fill('可以生成多长的视频？查询合成视频是否已经生成。')
    await references.screenshot({ path: '../../.cache/ic-010-query-references.png' })
    await field('assistant-run').click()
    await expect(field('tool-results').getByRole('listitem')).toHaveCount(queries.length)
    await expect(field('tool-results').getByRole('listitem')).toContainText(queries)
    await expect(field('tool-result-0')).toContainText('720p')
    await expect(field('tool-result-0')).toContainText('音频不可用')
    for (const i of [1, 2]) await expect(field('tool-result-' + i)).toContainText('未生成')
    await expect(field('run-no-change')).toBeVisible()
    await expect(field('canvas-version')).toHaveText('v1')
    await field('tool-results').screenshot({ path: '../../.cache/queries.png' })
    const orders = s.simulator.requests.filter(
      (r) => r.method === 'POST' && r.path === '/v1/models/invocations',
    )
    expect(orders.map((r) => (r.body as { purpose: string }).purpose)).toEqual([
      'text.generate',
      'text.generate',
    ])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
