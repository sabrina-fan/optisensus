import { SIM005_VERSION } from '../../api/test/support/mp-005-simulator-types.mts'
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { canvasBase } from '../../api/test/support/canvas-assistant-http.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from '../../api/test/support/mp-005-test-support.mts'
import { syntheticCanvasDocument } from '../app/ic-010/assistant-lab/assistant-types.ts'
import { type Harness, login, submitQuestion, withAssistant } from './support/qa-ica-browser.mts'

const profileKey = 'graph-chat'
const script = '分镜一，窗边小鸟。\n分镜二，晨光掠过树梢。'
const primary = 'create_primary_script_node'
const tools = [
  'get_selected_nodes',
  'get_upstream_nodes',
  'get_downstream_nodes',
  'get_connected_nodes',
  primary,
  'create_group',
  'create_connection',
]
async function setup(h: Harness, page: Page, origin: string) {
  const { group } = await h.scenario('graph')
  const sim = h.modelSimulator
  seedLProfile(sim, group.namespace, { profileKey, modelId: 'graph-chat-v1' })
  const post = (path: string, body: unknown) =>
    h.context().client.request(path, { method: 'POST', cookie: group.account.cookie, body })
  const document = { ...syntheticCanvasDocument(), autoTitlePending: true }
  const created = await post(canvasBase(group), { name: '待确认的画布名', document })
  expect(created.status).toBe(201)
  await login(page, origin, group.account.cookie)
  await page.goto(origin + '/ic-010/assistant-lab?workspaceId=' + group.workspaceId)
  const field = (id: string) => page.getByTestId(id)
  await expect(field('canvas-version')).toHaveText('v1')
  await field('grant-tool-get_canvas_summary').uncheck()
  for (const tool of tools) {
    await expect(field('grant-tool-' + tool)).toBeVisible()
    await field('grant-tool-' + tool).check()
  }
  await field('grant-create').click()
  const grant = await field('grant-token').getAttribute('data-grant-id')
  await field('grant-select').selectOption(grant ?? '')
  await field('model-profile-select').selectOption(profileKey)
  const selected = page
    .getByRole('group', { name: '本轮引用节点' })
    .getByRole('checkbox', { name: '合成笔记' })
  await selected.check()
  await field('turn-scope').selectOption('edit')
  return async function ask(name: string, args: Record<string, unknown>) {
    const invocation = invocationOf(
      await post(
        canvasBase(group).replace(/canvases$/u, 'models/invocations'),
        submitBody('stub-graph-' + name, { profileKey }),
      ),
      202,
    )
    sim.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-graph',
      replayed: false,
      invocation: {
        ...invocation,
        status: 'succeeded',
        output: { text: '', toolCalls: [{ id: 'graph', name, arguments: args }] },
      },
    })
    const done = page.waitForResponse('**/assistant/run')
    await submitQuestion(page, name === primary ? '以笔记为来源创建主剧本' : '将两个节点放在同一组')
    const response = await done
    expect(response.status()).toBe(200)
    const data = (await response.json()) as { change: { id: string; preview: { addedNodeIds: string[] } } }
    await expect(field('change-detail')).toHaveAttribute('data-change-id', data.change.id)
    await expect(field('canvas-version')).toHaveText('v1')
    await expect(selected).not.toBeChecked()
    return data.change.preview.addedNodeIds[0]!
  }
}

test('画布助手 · 主稿名称由用户同次确认，来源、尺寸、原文及撤销一致', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const ask = await setup(h, page, origin)
    const field = (id: string) => page.getByTestId(id)
    const nodeId = await ask(primary, {
      title: '窗外',
      projectTitle: '晨光',
      content: script,
      sourceNodeIds: ['text-1'],
    })
    await expect(field('change-after')).toContainText('窗外')
    await expect(field('change-preview')).toContainText('新增连线')
    const title = page.getByRole('checkbox', { name: '采用画布名「晨光」' })
    await expect(title).not.toBeChecked()
    await title.check()
    await field('change-confirm').click()
    await expect(field('canvas-name')).toHaveText('晨光')
    await expect(field('canvas-select').locator('option:checked')).toContainText('晨光 · v2')
    const node = field('canvas-node-' + nodeId)
    await expect(node).toContainText(script)
    await expect(node).toContainText('550×600')
    await expect(node).toHaveAttribute('data-selected', 'true')
    await expect(field('canvas-summary')).toHaveAttribute('data-edges', '2')
    await field('assistant-canvas-panel').screenshot({
      path: resolve('../../.cache/qa-ica/primary-script.png'),
    })
    await page.reload()
    await expect(field('canvas-name')).toHaveText('晨光')
    await expect(node).toContainText(script)
    await field('change-undo').click()
    await expect(field('canvas-version')).toHaveText('v3')
    await expect(field('canvas-name')).toHaveText('待确认的画布名')
    await expect(node).toHaveCount(0)
    await expect(field('canvas-summary')).toHaveAttribute('data-edges', '1')
  })
})

test('画布助手 · 建组确认后选中分组，刷新保留成员，撤销不删原节点', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const ask = await setup(h, page, origin)
    const field = (id: string) => page.getByTestId(id)
    const id = await ask('create_group', { title: '分镜区', nodeIds: ['text-1', 'text-2'] })
    await expect(field('change-operations')).toContainText('包含 2 个节点')
    await field('change-confirm').click()
    const node = field('canvas-node-' + id)
    await expect(node).toHaveAttribute('data-selected', 'true')
    await expect(node).toContainText('分镜区')
    await page.reload()
    for (const member of ['text-1', 'text-2'])
      await expect(field('canvas-node-' + member)).toContainText('所属分组 · 分镜区')
    await field('change-undo').click()
    await expect(field('canvas-version')).toHaveText('v3')
    await expect(node).toHaveCount(0)
    await expect(field('canvas-summary')).toHaveAttribute('data-nodes', '2')
    await expect(field('canvas-nodes')).not.toContainText('所属分组')
  })
})
