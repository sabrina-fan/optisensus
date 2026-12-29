import { test, expect, type Page } from '@playwright/test'
import { screenSizes } from './support/ui-ux-block-sizes.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { price, profileKey, project, startPricing } from './support/mp-video-price-project.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  submitInvocationsOf,
  setupVideoRuntime,
  blockLocal,
  gotoVideoPage,
  modelSubmitRequests,
} from './support/ic-008-video-runtime.mts'
import { removeMember } from './support/permissions-web-api.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'
import { login, openWorkflowPage } from './support/sh-005-workflow-web-flow.mts'

async function inspect(page: Page, name: string, primary: string) {
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/api/')) requests.push(r.method() + ' ' + new URL(r.url()).pathname)
  })
  await page.addStyleTag({ content: 'body {font-family: "Missing QA", sans-serif}' })
  for await (const { width, colorScheme } of screenSizes(page)) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
      fullPage: true,
      animations: 'disabled',
    })
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await expect.soft(page.getByTestId(primary)).toBeInViewport({ timeout: 500 })
  }
  expect.soft(requests).toEqual([])
}

test('视频加载恢复后直接编辑，底部布局保稿，长提示词不挤掉核价', async ({ page }) => {
  const s = await startPricing()
  try {
    const target = await project(s, 'cy', 'tools')
    await target.fund()
    price('unknown', null)
    await blockExternal(page, s.webBase, s.blocked, [s.assets.url])
    await loginBrowserAccount(page, s.webBase, target.email)
    await page.route(
      s.webBase + '/api/workbench/**/models/capabilities?*',
      (route) => route.fulfill({ status: 503, json: { message: '暂不可用' } }),
      { times: 1 },
    )
    await page.goto(target.url)
    const by = (id: string) => page.getByTestId('video-' + id)
    await by('load-retry').press('Enter')
    const prompt = by('param-prompt')
    await expect(prompt).toBeEnabled()
    await expect.soft(prompt).toBeFocused({ timeout: 700 })
    await by('model-select').selectOption(profileKey)
    await by('resolution').selectOption('720p')
    const long = '日出时海岸的风从右侧吹入 CameraShift120fps'.repeat(11)
    await prompt.fill(long)
    const start = s.modelSimulator.operations.length
    await inspect(page, 'video', 'video-param-prompt')
    await page.getByRole('button', { name: '底部', exact: true }).press('Enter')
    await inspect(page, 'bottom', 'video-param-prompt')
    await expect(prompt).toHaveValue(long)
    await expect(by('resolution')).toHaveValue('720p')
    await expect.soft(by('submit')).toBeInViewport({ timeout: 500 })
    await expect.soft(by('model-status')).toBeVisible({ timeout: 400 })
    await expect(page.getByRole('group', { name: '操作', exact: true })).toContainText('取消也可能产生费用', {
      timeout: 500,
    })
    await cancelRepeatedQuote(page)
    expect(submitInvocationsOf(s.modelSimulator, start)).toHaveLength(0)
    expect(s.blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('视频只读先看结果，按需核对参数，撤权后不可读取项目', async ({ page }) => {
  const runtime = await setupVideoRuntime()
  try {
    await blockLocal(page, runtime)
    await loginBrowserAccount(page, runtime.services.webBase, runtime.viewerEmail)
    const writes = modelSubmitRequests(page)
    await gotoVideoPage(page, runtime, false)
    await inspect(page, 'video-reader', 'video-task-panel')
    await expect.soft(page.getByTestId('video-model-status').first()).toBeVisible({ timeout: 500 })
    const model = page.getByTestId('video-model-select')
    await expect.soft(model).toBeHidden({ timeout: 500 })
    const toggle = page.getByRole('button', { name: '查看模型与参数', exact: true })
    await toggle.press('Enter', { timeout: 2000 })
    await expect(model).toBeVisible()
    await expect(page.getByTestId('video-submit')).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
    await removeMember(
      runtime.services.apiBase,
      runtime.owner.cookie,
      runtime.workspaceId,
      runtime.viewer.userId,
    )
    await page.reload()
    await expect(page.getByTestId('video-denied')).toBeVisible()
    expect(writes).toEqual([])
  } finally {
    await runtime.close()
  }
})

test('工作流先看当前进度，高级验证按需展开，重复操作与拒绝后无额外运行', async ({ page }) => {
  const s = await startWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    await openWorkflowPage(page, s, 'cy')
    const by = (id: string) => page.getByTestId('workflow-' + id)
    const posts: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/workflows')) posts.push(new URL(r.url()).pathname)
    })
    await by('start-run').evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expect(by('run')).toBeVisible()
    await expect(page.getByRole('region', { name: '时间线' }).getByTestId('workflow-steps')).toBeVisible()
    await inspect(page, 'flow', 'workflow-run-status')
    await expect.soft(by('demo-cycle')).toBeHidden({ timeout: 500 })
    const advanced = page.getByText('高级验证', { exact: true })
    await advanced.press('Enter')
    await expect(by('demo-cycle')).toBeEnabled()
    await advanced.press('Space')
    await expect(advanced).toBeFocused()
    await expect(by('demo-cycle')).toBeHidden()
    expect.soft(posts.filter((path) => path.endsWith('/runs'))).toHaveLength(1)
    await page.route(
      '**/runs/*/advance',
      (route) => route.fulfill({ status: 403, json: { message: '无权访问项目' } }),
      { times: 1 },
    )
    await by('refresh-run').press('Enter')
    await expect(by('error')).toBeVisible()
    await expect.soft(by('run')).toHaveCount(0, { timeout: 500 })
    await expect.soft(by('run-item')).toHaveCount(0, { timeout: 500 })
    await page.getByRole('button', { name: '重新加载工作流' }).press('Enter')
    await expect(by('run')).toBeFocused()
    expect(posts.filter((path) => path.endsWith('/runs'))).toHaveLength(1)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function cancelRepeatedQuote(page: Page) {
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/models/generate/'))
      requests.push(new URL(r.url()).pathname)
  })
  const submit = page.getByTestId('video-submit')
  await submit.evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  const dialog = page.getByRole('dialog', { name: '确认视频费用' })
  await expect(dialog.first()).toBeVisible()
  await expect.soft(dialog).toHaveCount(1)
  await expect(dialog.first()).toContainText('费用未知')
  await page.keyboard.press('Escape')
  await expect(submit).toBeFocused()
  expect(requests.map((path) => path.split('/').at(-1))).toEqual(['preflight', 'quote'])
}
