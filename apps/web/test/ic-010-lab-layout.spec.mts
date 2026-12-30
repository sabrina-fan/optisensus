import { screenSizes } from './support/ui-ux-block-sizes.mts'
import { fullCapabilities } from './support/video-generation-fixtures.mts'
import { expect, type Page } from '@playwright/test'
import { test } from './support/project-page-site.mts'
import { syntheticCanvasDocument } from '../app/ic-010/assistant-lab/assistant-types.ts'

const name = '雾中旅程 第1234567890幕 Scene-' + 'LONG_TITLE'.repeat(6)
const date = '2026-01-01T00:00:00Z'
const canvas = {
  id: 'scene',
  name,
  version: 1,
  status: 'active',
  createdAt: date,
  updatedAt: date,
  deletedAt: null,
  document: syntheticCanvasDocument(),
}
async function open(
  page: Page,
  url: string,
  role = 'ic-user-a',
  waitUntil: 'networkidle' | 'domcontentloaded' = 'networkidle',
) {
  const stats = { status: 200, writes: 0 }
  const root = url + '/api/ic/canvas/space/canvases'
  await page.context().addCookies([{ url, name: 'better-auth.session_token', value: role }])
  page.on('request', (request) => {
    if (request.method() !== 'GET') stats.writes++
  })
  await page.route(root, (r) =>
    stats.status === 200
      ? r.fulfill({ json: { status: 'ok', canvases: [canvas] } })
      : r.fulfill({ status: stats.status, json: { message: '画布无法访问', code: 'ACCESS_ERROR' } }),
  )
  await page.route(root + '/scene', (r) => r.fulfill({ json: { status: 'ok', canvas } }))
  await page.goto(url + '/ic-010/assistant-lab?workspaceId=space', { waitUntil })
  await expect(page.getByTestId('canvas-name')).toHaveText(name)
  return stats
}
test('IC-010 复核画布时区分短暂故障和撤权，恢复不重派，撤权清除已读作品', async ({ page, site }) => {
  const state = await open(page, site.url)
  const refresh = page.getByTestId('canvas-refresh')
  const input = page.getByTestId('assistant-message')
  await input.fill('未提交的草稿')
  state.status = 503
  await refresh.press('Enter')
  await expect(page.getByTestId('canvas-error')).toBeVisible()
  await expect(input).toHaveValue('未提交的草稿')
  state.status = 200
  await refresh.press('Enter')
  await expect(page.getByTestId('canvas-error')).toHaveCount(0)
  await expect(input).toHaveValue('未提交的草稿')
  state.status = 403
  await refresh.press('Enter')
  await expect(page.getByTestId('canvas-error')).toBeVisible()
  await expect(page.getByTestId('canvas-name')).toHaveCount(0)
  await expect(page.getByTestId('canvas-select')).not.toContainText(name)
  await expect(page.getByTestId('canvas-create')).toBeDisabled()
  await expect(page.getByTestId('grant-create')).toHaveCount(0)
  await expect(page.getByTestId('assistant-run')).toBeDisabled()
  await expect(input).toHaveValue('')
  await expect(refresh).toBeFocused()
  expect(state.writes).toBe(0)
})

test('IC-010 长名换行，窄屏可直接写消息，键盘查看节点后返回，调整宽度保留草稿', async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await open(page, site.url)
  const input = page.getByTestId('assistant-message')
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await expect.soft(input).toBeInViewport({ timeout: 1000 })
  await input.fill('继续创作')
  const toggle = page.getByText('节点与连线', { exact: true })
  await toggle.press('Enter')
  await expect(page.getByTestId('canvas-nodes')).toBeVisible()
  await toggle.press('Enter')
  await expect(toggle).toBeFocused()
  await expect(page.getByTestId('canvas-nodes')).toBeHidden()
  for (const width of [820, 1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(input).toHaveValue('继续创作')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  }
  await page.addStyleTag({ content: '*{font-family:monospace !important}' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  expect(state.writes).toBe(0)
})

async function mockLabTurn(page: Page, secondProfile = false, secondGrant = false) {
  await page.route('**/assistant/history', (r) => r.fulfill({ json: { status: 'ok', sessions: [] } }))
  await page.route('**/models/system-prompts', (r) => r.fulfill({ json: { status: 'ok', skillOptions: [] } }))
  const profile = fullCapabilities({
    profileKey: 'lab-chat',
    purpose: 'text.generate',
    modelId: 'chat-01',
    capabilities: ['text.generate'],
    parameters: {},
  })
  const alternate = fullCapabilities({
    profileKey: 'lab-alt',
    purpose: 'text.generate',
    modelId: 'chat-02',
    capabilities: ['text.generate'],
    parameters: {},
  })
  const profiles = secondProfile ? [profile, alternate] : [profile]
  await page.route('**/models/capabilities?*', (r) => r.fulfill({ json: { status: 'ok', profiles } }))
  const grant = {
    id: 'lab-read',
    canvasId: 'scene',
    allowedTools: ['get_canvas_summary'],
    allowedNodeIds: [],
    status: 'active',
    revision: 1,
    createdAt: date,
    updatedAt: date,
    revokedAt: null,
  }
  const grants = secondGrant ? [grant, { ...grant, id: 'lab-other' }] : [grant]
  for (const [name, items] of Object.entries({ grants, audit: [], changes: [] })) {
    await page.route('**/assistant/' + name, (r) => r.fulfill({ json: { status: 'ok', [name]: items } }))
  }
  const reply =
    '第一幕 · 码头\n雾慢慢散开。\n\n' + '镜头从船头移向岸边。Scene-0123\n'.repeat(22) + 'A'.repeat(120)
  await page.route('**/assistant/run', (r) => {
    expect(r.request().postDataJSON()).toMatchObject({ grantId: grant.id })
    return r.fulfill({
      json: {
        status: 'ok',
        reply,
        invocation: {
          invocationId: 'demo',
          status: 'ok',
          provider: 'local',
          modelId: profile.modelId,
          profileKey: profile.profileKey,
          usage: { totalTokens: 72 },
        },
        toolResults: [{ name: 'get_canvas_summary', callId: 'summary', kind: 'read', result: {} }],
        change: null,
        canvasVersion: 1,
      },
    })
  })
  return reply
}

test('IC-010 画布与对话可独立定位，长答保留分段，工具结果与技术详情不重复提交', async ({ page, site }) => {
  const reply = await mockLabTurn(page)
  const stats = await open(page, site.url)
  const field = (key: string) => page.getByTestId(key)
  await field('grant-select').selectOption('lab-read', { timeout: 4000 })
  await field('assistant-message').fill('总结画布')
  await expect(field('model-capability-meta')).toContainText('lab-chat')
  await expect(page.getByText(/本轮允许摘要/)).toContainText('可能扣费')
  await expect(field('assistant-run')).toBeEnabled()
  const before = stats.writes
  await field('assistant-run').press('Enter')
  await expect(field('run-reply')).toHaveText(reply, { timeout: 4000 })
  await expect(field('tool-results')).toContainText('get_canvas_summary')
  await expect(field('run-invocation')).toContainText('72 tokens')
  const tech = field('assistant-tech-details').locator('summary')
  await tech.press('Enter')
  await expect(field('assistant-tech-details')).toContainText('text.generate')
  await tech.press('Space')
  await expect(tech).toBeFocused()
  expect.soft(await field('run-reply').innerText()).toBe(reply)
  await expect
    .soft(page.getByRole('region', { name: '画布与节点' }).getByTestId('canvas-refresh'))
    .toBeVisible({ timeout: 700 })
  await expect
    .soft(page.getByRole('region', { name: '助手对话与结果' }).getByTestId('run-form'))
    .toBeVisible({ timeout: 700 })
  for await (const { width, colorScheme } of screenSizes(page)) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: test.info().outputPath('lab-' + width + '-' + colorScheme + '.png') })
    await field('run-result').screenshot({
      path: test.info().outputPath('answer-' + width + '-' + colorScheme + '.png'),
    })
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect.soft(await field('run-result').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  expect(stats.writes - before).toBe(1)
})

test('IC-010 从验收页进入同空间画布，键盘切换助手功能保留未发消息', async ({ page, site }) => {
  await mockLabTurn(page)
  await open(page, site.url)
  const link = page.getByRole('link', { name: '进入画布项目' })
  await expect(link).toHaveAttribute('href', '/ic-001/canvas?workspaceId=space')
  await link.press('Enter')
  await page.getByRole('button', { name: '画布助手', exact: true }).press('Enter', { timeout: 5000 })
  const input = page.getByTestId('assistant-message')
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-chat')
  await input.fill('画布内未发消息')
  const runs: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/assistant/run')) runs.push(r.url())
  })
  for (const key of ['grant', 'change', 'audit', 'chat']) {
    const tab = page.getByTestId('assistant-tab-' + key)
    await tab.press('Enter')
    await expect(tab).toHaveAttribute('aria-pressed', 'true')
    await expect(tab).toBeFocused()
    await expect(page.getByTestId('assistant-' + (key === 'chat' ? 'run' : key) + '-panel')).toBeVisible()
  }
  await expect(input).toHaveValue('画布内未发消息')
  await expect(page.getByTestId('assistant-options-toggle')).toBeVisible()
  expect(runs).toEqual([])
})

async function holdCapabilities(page: Page) {
  let release!: () => void
  let started!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const requestStarted = new Promise<void>((resolve) => {
    started = resolve
  })
  await page.route('**/models/capabilities?*', async (route) => {
    started()
    await held
    await route.fallback()
  })
  return { release, started: requestStarted }
}

test('IC-010 独立页首次能力加载前输入在加载后保留，显式切换模型按 conversationKey 重置', async ({
  page,
  site,
}) => {
  await mockLabTurn(page, true)
  const held = await holdCapabilities(page)
  await open(page, site.url, 'ic-user-a', 'domcontentloaded')
  const runs: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/assistant/run')) runs.push(request.url())
  })
  const input = page.getByTestId('assistant-message')
  await held.started
  await expect(page.getByTestId('model-profile-select')).toBeDisabled()
  await input.fill('首载输入')
  await expect(input).toHaveValue('首载输入')
  await expect(input).toBeFocused()
  held.release()
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-chat')
  await expect(page.getByTestId('model-profile-select')).toBeEnabled()
  await expect(page.getByTestId('assistant-message')).toHaveCount(1)
  await expect(input).toHaveValue('首载输入')
  expect(runs).toEqual([])
  await page.getByTestId('model-profile-select').selectOption('lab-alt')
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-alt')
  await expect(page.getByTestId('model-capability-meta')).toContainText('chat-02')
  await expect(input).toHaveValue('')
  expect(runs).toEqual([])
})

test('IC-010 画布助手首次能力加载前输入加载后保留，同空间切 tab 保稿且显式切换模型重置', async ({
  page,
  site,
}) => {
  await mockLabTurn(page, true)
  const held = await holdCapabilities(page)
  await page.context().addCookies([{ url: site.url, name: 'better-auth.session_token', value: 'ic-user-a' }])
  const root = site.url + '/api/ic/canvas/space/canvases'
  await page.route(root, (r) => r.fulfill({ json: { status: 'ok', canvases: [canvas] } }))
  await page.route(root + '/scene', (r) => r.fulfill({ json: { status: 'ok', canvas } }))
  await page.goto(site.url + '/ic-001/canvas?workspaceId=space', { waitUntil: 'domcontentloaded' })
  const trigger = page.getByRole('button', { name: '画布助手', exact: true })
  await expect(trigger).toBeVisible({ timeout: 5000 })
  await trigger.press('Enter')
  const input = page.getByTestId('assistant-message')
  await expect(input).toBeVisible()
  await held.started
  await expect(page.getByTestId('model-profile-select')).toBeDisabled()
  await input.fill('能力加载前草稿')
  await expect(input).toHaveValue('能力加载前草稿')
  await expect(input).toBeFocused()
  held.release()
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-chat')
  await expect(page.getByTestId('assistant-message')).toHaveCount(1)
  await expect(input).toHaveValue('能力加载前草稿')
  await expect(input).toBeFocused()
  const runs: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/assistant/run')) runs.push(request.url())
  })
  for (const key of ['grant', 'change', 'audit', 'chat']) {
    const tab = page.getByTestId('assistant-tab-' + key)
    await tab.press('Enter')
    await expect(tab).toHaveAttribute('aria-pressed', 'true')
    await expect(tab).toBeFocused()
    await expect(page.getByTestId('assistant-' + (key === 'chat' ? 'run' : key) + '-panel')).toBeVisible()
  }
  await expect(input).toHaveValue('能力加载前草稿')
  await expect(page.getByTestId('assistant-run-panel')).toHaveCount(1)
  await expect(page.getByRole('button', { name: '关闭画布助手' })).toBeVisible()
  expect(runs).toEqual([])
  await page.getByTestId('model-profile-select').selectOption('lab-alt')
  await expect(page.getByTestId('model-profile-select')).toHaveValue('lab-alt')
  await expect(page.getByTestId('assistant-message')).toHaveValue('')
})

test('IC-010 切回已有授权恢复各自模型和重试键，不把另一授权的草稿带入本轮', async ({ page, site }) => {
  await mockLabTurn(page, true, true)
  const runs: unknown[] = []
  await page.route('**/assistant/run', (r) => {
    runs.push(r.request().postDataJSON())
    return r.abort()
  })
  await open(page, site.url)
  const grants = page.getByTestId('grant-select')
  const models = page.getByTestId('model-profile-select')
  const input = page.getByTestId('assistant-message')
  await grants.selectOption('lab-read')
  await models.selectOption('lab-alt')
  await input.fill('第二模型的草稿')
  await page.getByTestId('assistant-run').click()
  await expect(page.getByTestId('run-error')).toBeVisible()
  await grants.selectOption('lab-other')
  await expect(input).toHaveValue('')
  await models.selectOption('lab-chat')
  await input.fill('第一模型下尚未发送的内容')
  await grants.selectOption('lab-read')
  await expect(input).toHaveValue('')
  await expect(models).toHaveValue('lab-alt')
  await page.reload()
  await expect(grants).toHaveValue('lab-read')
  await expect(models).toHaveValue('lab-alt')
  await input.fill('第二模型的草稿')
  await page
    .getByTestId('assistant-run-panel')
    .screenshot({ path: test.info().outputPath('grant-profile.png') })
  await page.getByTestId('assistant-run').click()
  await expect(page.getByTestId('run-error')).toBeVisible()
  expect(runs).toHaveLength(2)
  expect(runs[1]).toEqual(runs[0])
  expect(runs[1]).toMatchObject({
    grantId: 'lab-read',
    profileKey: 'lab-alt',
    expectedModel: { modelId: 'chat-02' },
  })
  await grants.selectOption('lab-other')
  await expect(models).toHaveValue('lab-chat')
  expect(runs).toHaveLength(2)
})

test('IC-010 已存授权的模型不可用时不得借当前档案送出，用户可重新选档', async ({ page, site }) => {
  await mockLabTurn(page)
  await page.addInitScript(() => sessionStorage.setItem('ica-choice:space:scene:lab-read', 'removed'))
  let runs = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/assistant/run')) runs++
  })
  await open(page, site.url)
  const model = page.getByTestId('model-profile-select')
  await expect(model).toHaveValue('lab-chat')
  await page.getByTestId('grant-select').selectOption('lab-read')
  await page.getByTestId('assistant-message').fill('待重新选档')
  await expect(page.getByTestId('assistant-run')).toBeDisabled()
  await expect(model).toHaveValue('')
  await model.selectOption('lab-chat')
  await expect(page.getByTestId('assistant-message')).toHaveValue('')
  expect(runs).toBe(0)
})
