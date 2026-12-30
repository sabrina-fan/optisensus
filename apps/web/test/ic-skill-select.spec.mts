import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { canvasDoc } from '../../api/test/support/canvas-assistant-http.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { bundle } from './business-host-support.mts'
import { withAssistant, login, observePosts, type Harness } from './support/qa-ica-browser.mts'

test.use({ trace: 'off', viewport: { width: 1440, height: 960 } })
const question = '请概括合成笔记'
async function setup(page: Page, h: Harness, origin: string) {
  const { group, project } = await h.scenario('skills')
  const { account, workspaceId } = group
  seedLProfile(h.modelSimulator, group.namespace, {
    profileKey: 'canvas-chat',
    modelId: 'vendor-l-canvas-summary-v1',
  })
  await login(page, origin, account.cookie)
  const root = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic'
  async function fixture(path: string, method = 'GET', body?: unknown) {
    const response = await h.context().client.request(root + path, { cookie: account.cookie, method, body })
    expect(response.status).toBeLessThan(300)
    return response.body
  }
  const skills = Array.from({ length: 5 }, (_, i) => ({
    id: 'story' + i,
    enabled: true,
    instruction: 'PUBLIC-' + i,
    files: [],
  }))
  await fixture('/models/system-prompts', 'PUT', {
    image: '',
    video: '',
    text: '',
    workflow: '',
    workflowAgent: '',
    systemSkills: JSON.stringify(skills),
  })
  const { canvas } = (await fixture('/canvases', 'POST', { name: '技能验收', document: canvasDoc() })) as {
    canvas: { id: string }
  }
  const { grant } = (await fixture('/canvases/' + canvas.id + '/assistant/grants', 'POST', {
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: ['text-1'],
  })) as { grant: { id: string } }
  const scope = {
    actor: createHash('sha256').update(account.userId).digest('hex'),
    detail: await fixture('/projects'),
    projectId: project.id,
    grantId: grant.id,
    canvasId: canvas.id,
  }
  const html = await readFile(new URL('./support/ic-skill-select.html', import.meta.url), 'utf8')
  const scripts = await bundle(['host', 'shared', 'ic'])
  await page.route(origin + '/skills/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice('/skills'.length)
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: html.replace('null', () => JSON.stringify(scope).replaceAll('<', '\\u003c')),
      })
    const code = scripts.get(path)
    return code ? route.fulfill({ contentType: 'text/javascript', body: code }) : route.abort()
  })
  return { workspaceId, canvasId: canvas.id, grantId: grant.id }
}
async function choose(page: Page) {
  const item = (name: string) => page.getByRole('checkbox', { name })
  await item('个人 · 分镜').check({ timeout: 8000 })
  await item('个人 · 分镜').check({ timeout: 8000 })
  for (let i = 0; i < 4; i++) await item('公共 · story' + i).check()
  await item('公共 · story4').click()
  await expect(item('公共 · story4')).not.toBeChecked()
  await expect(page.getByText('最多选择 5 项技能', { exact: true })).toBeVisible()
  await item('公共 · story1').uncheck()
}
async function htmlFlow(page: Page, origin: string) {
  await page.goto(origin + '/skills/')
  await page.getByLabel('名称').fill('分镜')
  await page.getByLabel('指令').fill('PRIVATE-SYNTH')
  await page.getByText('保存个人技能').click()
  await expect(page.getByText('个人 · 分镜')).toBeVisible({ timeout: 10000 })
  await page.reload()
  await page.getByLabel('创作需求').fill(question)
  await page.getByLabel('引用合成笔记').check()
  await choose(page)
  await page.locator('main').screenshot({ path: '../../.cache/skill-html.png' })
  const send = page.getByRole('button', { name: '发送' })
  await page.route('**/assistant/run', (route) => route.abort(), { times: 1 })
  await send.click()
  await expect(page.locator('output')).toContainText('暂不可用')
  await expect(page.locator('#skills :checked')).toHaveCount(4)
  await send.click()
  await expect(page.locator('output')).toHaveText('本轮已发送', { timeout: 12000 })
  await expect(page.locator('#skills :checked')).toHaveCount(0)
}
test('IC-SKILL-SELECT 独立 HTML 与画布助手混选，移除和失败恢复', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { workspaceId, canvasId, grantId } = await setup(page, h, origin)
    const requests = observePosts(page, '/assistant/run')
    await htmlFlow(page, origin)
    expect(requests[0]).toMatchObject({
      grantId,
      selectedNodeIds: ['text-1'],
      messages: [{ role: 'user', content: question }],
    })
    const check = () => {
      const sent = JSON.stringify(h.modelSimulator.requests.at(-1)?.body)
      for (const text of ['PRIVATE-SYNTH', 'PUBLIC-0', 'PUBLIC-2', 'PUBLIC-3', '合成笔记', question])
        expect(sent).toContain(text)
      expect(sent).not.toMatch(/PUBLIC-1|PUBLIC-4/)
    }
    check()
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + workspaceId + '&canvasId=' + canvasId)
    await page.getByRole('button', { name: '画布助手', exact: true }).click()
    await page.getByTestId('grant-select').selectOption(grantId)
    await page.getByTestId('model-profile-select').selectOption('canvas-chat')
    await page.getByTestId('assistant-message').fill(question)
    await page.getByTestId('assistant-options-toggle').click()
    await page.getByRole('group', { name: '本轮引用节点' }).getByRole('checkbox').check()
    await choose(page)
    await page
      .getByRole('group', { name: '本轮技能 · 4/5' })
      .evaluate((element) => element.scrollIntoView({ block: 'start' }))
    await page.getByRole('region', { name: '画布助手' }).screenshot({ path: '../../.cache/skill-react.png' })
    await page.getByTestId('assistant-options-toggle').click()
    const run = page.getByTestId('assistant-run')
    await page.route('**/assistant/run', (route) => route.abort(), { times: 1 })
    await run.click()
    await expect(page.getByTestId('assistant-message')).toHaveValue(question)
    await expect(page.getByTestId('run-error')).toContainText('暂不可用')
    await expect(run).toBeEnabled()
    await run.click()
    await expect(page.getByTestId('assistant-message')).toHaveValue('', { timeout: 12000 })
    check()
    expect(requests).toHaveLength(4)
    expect(requests[1]).toEqual(requests[0])
    expect(requests[3]).toEqual(requests[2])
    expect(requests[3]).toMatchObject({
      grantId,
      selectedNodeIds: ['text-1'],
      messages: [{ role: 'user', content: question }],
      systemSkill: requests[0]!.systemSkill,
    })
    expect(requests[3]!.systemSkill).toHaveLength(4)
    await page.getByTestId('assistant-options-toggle').click()
    await expect(page.getByRole('checkbox', { name: '个人 · 分镜' })).not.toBeChecked()
    await createAndReopen(page)
    expect(requests).toHaveLength(4)
  })
})

async function createAndReopen(page: Page) {
  await page.getByText('新建个人技能').click()
  await page.getByLabel('技能名称').fill('光线')
  await page.getByLabel('技能指令').fill('合成冷光')
  await page.getByRole('button', { name: '保存个人技能' }).click()
  await expect(page.getByRole('checkbox', { name: '个人 · 光线' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '画布助手', exact: true }).click()
  await page.getByTestId('assistant-options-toggle').click()
  await expect(page.getByRole('checkbox', { name: '个人 · 光线' })).toBeVisible()
  await expect(page.getByText('本轮技能 · 0/5')).toBeVisible()
  await expect(page.getByTestId('history-transcript')).not.toContainText('PRIVATE-SYNTH')
}
