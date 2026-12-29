import { expect, test, type Page } from '@playwright/test'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { resolve } from 'node:path'
import { readable } from './support/qa-business-visual.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  permissionChangedPassword,
} from '../../api/test/support/permissions-http-flow.mts'
import { submitLoginForm } from './support/permissions-web-browser.mts'
import {
  chatControls,
  submitQuestion,
  login,
  withAssistant,
  type Harness,
} from './support/qa-ica-browser.mts'

test.use({ trace: 'off', screenshot: 'off', video: 'off', viewport: { width: 1440, height: 900 } })

async function openBoard(page: Page, h: Harness, origin: string, chatModes?: Record<string, unknown>) {
  const { group } = await h.scenario('board-mcp')
  seedLProfile(h.modelSimulator, group.namespace, {
    profileKey: 'canvas-chat',
    modelId: 'vendor-l-canvas-summary-v1',
    ...(chatModes && { provider: 'bailian', chatModes }),
  })
  await login(page, origin, group.account.cookie)
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
  await page.getByRole('button', { name: '新建空白画布' }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  // 避免失败时 Playwright 的可访问性快照收录一次性令牌。
  await page.addStyleTag({ content: '[data-testid="grant-token-value"] { visibility: hidden }' })
  return group
}

test('IC-010 正式画布有未保存编辑时仍能撤权，保留草稿并禁止新授权', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await openBoard(page, h, origin)
    const assistant = page.getByRole('button', { name: '画布助手', exact: true })
    await assistant.click()
    await page.getByTestId('assistant-tab-grant').click()
    const create = page.getByRole('button', { name: '创建 MCP 授权' })
    await create.click()
    const revoke = page.getByRole('button', { name: '立即撤权' })
    await expect(revoke).toBeEnabled()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '添加文本', exact: true }).click()
    await assistant.click()
    await page.getByTestId('assistant-tab-grant').click()
    await expect(create).toBeDisabled()
    await expect(revoke).toBeEnabled()
    await expect(page.getByTestId('grant-token')).toHaveCount(0)
    await revoke.scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve('../../.cache/ic-010/draft.png') })
    await revoke.click()
    await expect(page.getByTestId('grant-list')).toContainText('已撤销')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('board-save')).toBeEnabled()
    await expect(page.getByTestId('board-node')).toHaveCount(1)
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  })
})

async function reloadBeforeReceipt(page: Page, question: string) {
  let received!: (status: number) => void
  let release!: () => void
  const saved = new Promise<number>((resolve) => {
    received = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/assistant/run',
    async (route) => {
      const response = await route.fetch()
      received(response.status())
      await gate
      await route.abort()
    },
    { times: 1 },
  )
  try {
    await submitQuestion(page, question)
    expect(await saved).toBe(200)
    await expect(page.getByTestId('history-transcript')).not.toContainText(question)
    await page.reload()
  } finally {
    release()
  }
}

async function authorizeText(page: Page) {
  const field = (id: string) => page.getByTestId(id)
  const trigger = page.getByRole('button', { name: '画布助手', exact: true })
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  await page.getByRole('button', { name: '添加图片', exact: true }).click()
  await field('board-save').click()
  await expect(field('canvas-version')).toHaveText('v2')
  await trigger.click()
  await page.getByTestId('assistant-tab-grant').click()
  const nodes = field('grant-node-list').getByRole('checkbox')
  await expect(nodes).toHaveCount(2)
  const excluded = (await nodes.last().getAttribute('data-testid'))!.slice('grant-node-'.length)
  await nodes.last().uncheck()
  const allowed = (await nodes.first().getAttribute('data-testid'))!.slice('grant-node-'.length)
  await page.getByRole('button', { name: '创建 MCP 授权' }).click()
  await expect(field('grant-token')).toBeVisible()
  const grant = await field('grant-token').getAttribute('data-grant-id')
  if (!grant) throw new Error('缺少授权编号')
  await expect(field('grant-list')).toContainText('节点：' + allowed)
  await expect(field('grant-list')).not.toContainText(excluded)
  await expect(field('grant-list')).toContainText('工具：get_canvas_summary')
  await page.getByTestId('assistant-tab-chat').click()
  await field('grant-select').selectOption(grant)
  await field('model-profile-select').selectOption('canvas-chat')
  await page.getByTestId('assistant-options-toggle').click()
  const refs = page.getByRole('group', { name: '本轮引用节点' }).getByRole('checkbox')
  await expect(refs).toHaveCount(1)
  await refs.check()
  return { allowed, grant, refs, trigger }
}

async function checkViewer(
  page: Page,
  h: Harness,
  origin: string,
  group: Awaited<ReturnType<typeof openBoard>>,
  question: string,
) {
  const boardUrl = page.url()
  const field = (id: string) => page.getByTestId(id)
  const ctx = h.context()
  const viewer = await createActiveAccount(ctx, 'reader@example.test', '画布读者')
  const invitation = await inviteMember(ctx, group.account.cookie, group.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invitation)
  async function switchAccount(email: string) {
    await field('sign-out-button').click()
    await expect(page).toHaveURL(origin + '/login')
    await submitLoginForm(page, email, permissionChangedPassword)
    await expect(field('workbench-detail').or(field('workbench-page'))).toBeVisible()
    await page.goto(boardUrl)
  }
  await switchAccount(viewer.email)
  await expect(field('board-status')).toContainText('只读')
  await page.getByRole('button', { name: '画布助手', exact: true }).click()
  await page.getByTestId('assistant-tab-grant').click()
  await expect(field('grant-create')).toBeDisabled()
  await expect(field('grant-empty')).toBeVisible()
  await page.getByTestId('assistant-tab-chat').click()
  await expect(field('grant-select').getByRole('option')).toHaveCount(1)
  await expect(field('history-transcript')).not.toContainText(question)
  await expect(field('grant-token')).toHaveCount(0)
  await switchAccount(group.account.email)
}

test('IC-010 正式画布限定引用范围，回执前刷新和重新登录只读回原轮，撤权后隔离历史', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const group = await openBoard(page, h, origin)
    const { field, panel, requests } = chatControls(page)
    const { allowed, grant, refs, trigger } = await authorizeText(page)
    const question = '请概括我选中的文本'
    await reloadBeforeReceipt(page, question)
    expect(requests[0]).toMatchObject({ grantId: grant, selectedNodeIds: [allowed] })
    const checkRestored = async () => {
      await trigger.click()
      await expect(field('grant-select')).toHaveValue(grant)
      await expect(panel).toContainText(question)
      await expect(panel).toContainText('已读取画布')
      await expect(field('grant-token')).toHaveCount(0)
      const toggle = field('assistant-options-toggle')
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
      await expect(refs).toHaveCount(1)
    }
    await checkRestored()
    await panel.scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve('../../.cache/ic-010/restored.png') })
    await checkViewer(page, h, origin, group, question)
    await checkRestored()
    await page.getByTestId('assistant-tab-grant').click()
    const revoke = page.getByRole('button', { name: '立即撤权' })
    await revoke.scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve('../../.cache/ic-010/active.png') })
    await revoke.click()
    await expect(field('grant-list')).toContainText('已撤销')
    await expect(field('grant-select')).toHaveValue('')
    await expect(refs).toHaveCount(0)
    await expect(panel).not.toContainText(question)
    await page.reload()
    await trigger.click()
    await page.getByTestId('assistant-tab-grant').click()
    await expect(field('grant-list')).toContainText('已撤销')
    await expect(revoke).toHaveCount(0)
    await field('grant-list').scrollIntoViewIfNeeded()
    await page.screenshot({ path: resolve('../../.cache/ic-010/revoked.png') })
    await page.getByTestId('assistant-tab-chat').click()
    await expect(field('grant-select').getByRole('option')).toHaveCount(1)
    expect(requests).toHaveLength(1)
  })
})

test('IC-010 正式画布仅在授权内允许自动回退，切换不送单且历史分开', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    await openBoard(page, h, origin)
    const { field, requests, send, panel } = chatControls(page)
    const { grant, allowed } = await authorizeText(page)
    await expect(field('assistant-tool-mode')).toBeHidden()
    await page.getByText('高级设置', { exact: true }).click()
    await expect(field('assistant-tool-mode').locator('option[value="strict-json"]')).toBeDisabled()
    const mode = field('assistant-tool-mode')
    await expect(mode).toHaveValue('auto')
    await expect(mode.getByRole('option', { name: '自动回退', exact: true })).toHaveCount(1)
    await expect(mode).toHaveAccessibleDescription(/最多额外调用一次.*分别计量.*费用/)
    await expect(mode).toHaveAccessibleDescription(/首次使用原生工具.*回退信号.*结构化 JSON/)
    await expect(mode).toHaveAccessibleDescription(
      /回退成功后.*同一对话.*授权、工具范围和模型配置不变.*可直接沿用结构化 JSON.*每轮.*重新核验权限/,
    )
    const question = '概括这段文字'
    await field('assistant-message').fill(question)
    await expect(field('assistant-run')).toBeEnabled()
    const hint = page.getByText('首次使用原生工具。')
    await hint.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await expect(hint).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath('auto-mode.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    await hint.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await expect(mode).toBeInViewport({ ratio: 1 })
    await expect(hint).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath('auto-mode-390.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 1440, height: 900 })
    expect(requests).toHaveLength(0)
    await send(question)
    await expect(field('run-reply')).toHaveText('已读取画布')
    expect(requests[0]).toMatchObject({ toolMode: 'auto', grantId: grant, selectedNodeIds: [allowed] })
    await mode.selectOption('native')
    await expect(mode).toHaveValue('native')
    await expect(panel).not.toContainText(question)
    await mode.selectOption('auto')
    await expect(panel).toContainText(question)
    await expect(panel).toContainText('已读取画布')
    await field('grant-select').selectOption('')
    await expect(mode).toHaveCount(0)
    await expect(panel).not.toContainText(question)
    await field('grant-select').selectOption(grant)
    await expect(mode).toHaveValue('auto')
    expect(requests).toHaveLength(1)
  })
})

for (const theme of ['light', 'dark'] as const) {
  test(`IC-010 正式画布 390 授权编号完整可见并可撤权 ${theme}`, async ({ page }, info) => {
    await withAssistant(page, async (h, origin) => {
      await page.emulateMedia({ colorScheme: theme })
      await openBoard(page, h, origin)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const { grant } = await authorizeText(page)
      await page.setViewportSize({ width: 390, height: 844 })
      const select = page.getByTestId('grant-select')
      const number = page.getByTestId('run-form').getByText(grant, { exact: true })
      await select.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await page.screenshot({ path: info.outputPath('grant-' + theme + '.png'), animations: 'disabled' })
      await expect(select).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId('model-profile-select')).toBeInViewport({ ratio: 1 })
      const model = page.getByTestId('model-capability-meta')
      await expect(model).toContainText('canvas-chat')
      await expect(model).toContainText('vendor-l-canvas-summary-v1')
      await readable(model, theme)
      await expect(select).toHaveAccessibleDescription('授权编号 ' + grant)
      await readable(number, theme)
      await page.getByTestId('assistant-tab-grant').click()
      const row = page.getByTestId('grant-row-' + grant)
      const revoke = row.getByRole('button', { name: '立即撤权' })
      await revoke.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await readable(row.getByText(grant, { exact: true }), theme)
      await readable(row.getByText('有效 · rev', { exact: false }), theme)
      await readable(revoke, theme)
      await page.screenshot({ path: info.outputPath('revoke-' + theme + '.png'), animations: 'disabled' })
      await revoke.click()
      await expect(row).toContainText('已撤销')
      await readable(row.getByText('已撤销', { exact: false }), theme)
      await page.screenshot({ path: info.outputPath('revoked-' + theme + '.png'), animations: 'disabled' })
      await expect(revoke).toHaveCount(0)
      await expect(select).toHaveValue('')
      await expect(number).toHaveCount(0)
    })
  })
}

test('SH-AI-MODE 正式画布展示已发布能力、费用和不可用原因，切换不送单', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    await openBoard(page, h, origin, {
      api: 'chat.completions',
      nativeTools: true,
      strictJsonSchema: true,
      jsonSchema: false,
      promptJson: true,
      evidence: '模拟',
      limitations: '不支持普通 Schema',
    })
    const { field, requests } = chatControls(page)
    await authorizeText(page)
    const mode = field('assistant-tool-mode')
    await expect(mode).toBeHidden()
    const reason = page.getByText(/仅收到专用回退信号时改用提示词 JSON/u)
    await expect(reason).toContainText('两次调用分别计量')
    await reason.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await expect(reason).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath('published.png') })
    await page.getByText('高级设置', { exact: true }).click()
    await expect(mode).toHaveValue('auto')
    await expect(mode.locator('option[value="strict-json"]')).toBeDisabled()
    await field('assistant-message').fill('概括画布')
    await mode.selectOption('structured-json')
    await expect(mode.locator('option:checked')).toContainText('仅查看历史')
    await expect(field('assistant-run')).toBeDisabled()
    await mode.selectOption('prompt-json')
    await expect(field('assistant-run')).toBeEnabled()
    expect(requests).toHaveLength(0)
  })
})
