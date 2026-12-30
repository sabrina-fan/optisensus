import { asRecord } from '../lib/identity-client.ts'
import { expect, test, type Page } from '@playwright/test'
import {
  blockLocal,
  IC008_ASSETS,
  IC008_MODELS,
  prepareCyProject,
  setupVideoRuntime,
  submitInvocationsOf,
  type VideoRuntime,
} from './support/ic-008-video-runtime.mts'
import { addReference, fillPrompt, selectModel } from './support/ic-008-video-flow.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { assetsPayload, deferred } from './ui-project-video-foundation-fixtures.spec.mts'

let runtime: VideoRuntime
let cyId: string
type Bench = 'ic' | 'cy'
const identity = '**/api/workbench'
const prompt = '离线前尚未保存的海岸晨光'
test.beforeAll(async () => {
  runtime = await setupVideoRuntime()
  cyId = await prepareCyProject(runtime)
})
test.afterAll(async () => {
  if (!runtime) return
  await runtime.close()
  expect(runtime.services.blocked).toEqual([])
  expect(submitInvocationsOf(runtime.services.modelSimulator)).toEqual([])
})

async function openDraft(page: Page, workbench: Bench) {
  page.setDefaultTimeout(12000)
  await blockLocal(page, runtime)
  const {
    workspaceId,
    services: { webBase },
  } = runtime
  await loginBrowserAccount(page, webBase, runtime.ownerEmail)
  const projectId = workbench === 'cy' ? cyId : runtime.projectId
  if (workbench === 'cy')
    await page.route('**/projects/' + projectId + '/assets', (route) =>
      route.fulfill({
        json: assetsPayload({
          workspaceId,
          workbench,
          projectId,
          body: {},
          url: new URL(route.request().url()),
        }),
      }),
    )
  const requests: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (
      path.includes('/models/generate') ||
      path.endsWith('/projects') ||
      path === '/api/workbench' ||
      path.endsWith('/assets') ||
      path.endsWith('/models/capabilities')
    )
      requests.push(r.method() + ' ' + path.split('/').at(-1))
  })
  await page.route('**/models/generate', (route) => route.abort())
  await page.goto(webBase + '/workbench/' + workbench + '?workspaceId=' + workspaceId)
  if (workbench === 'cy') {
    const project = page.getByTestId('detail-project-item').filter({ hasText: '合成 CY 视频项目' })
    await expect(project.getByRole('link', { name: '图书工作室' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'AI 视频创作', includeHidden: true })).toHaveCount(0)
    await expect(page.locator('a[href*="/' + projectId + '/video?"]')).toHaveCount(0)
    await page.goto(webBase + '/workbench/cy/projects/' + projectId + '/video?workspaceId=' + workspaceId)
  } else {
    await page.getByTestId('detail-ic-video-link').click()
  }
  await expect(page.getByTestId('video-page')).toHaveAttribute('data-workbench', workbench)
  await selectModel(page, IC008_MODELS.full)
  await fillPrompt(page, prompt)
  await page.getByTestId('video-aspect-ratio').selectOption('9:16')
  await expect(page.getByText(/我的视频账单/u)).toBeVisible()
  requests.length = 0
  return requests
}

async function wake(page: Page) {
  const response = page.waitForResponse(identity)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  return (await response).status()
}
async function shot(page: Page, name: string) {
  await page.screenshot({
    path: test.info().outputPath(name + '.png'),
    animations: 'disabled',
    fullPage: true,
  })
}

for (const bench of ['ic', 'cy'] as const) {
  test(bench + ' 暂时离线隐藏草稿，恢复后原位继续编辑，不重读素材与账单', async ({ page }) => {
    const requests = await openDraft(page, bench)
    const asset = bench === 'ic' ? IC008_ASSETS.grid.assetId : cyId + '-asset'
    await addReference(page, 0, 'first_frame', asset)
    const input = page.getByTestId('video-param-prompt')
    await input.focus()
    await page.route(identity, (r) => r.fulfill({ status: 503, json: {} }), { times: 1 })
    expect(await wake(page)).toBe(503)
    await expect(page.getByText(/暂时无法核对视频项目权限/u)).toBeVisible()
    await expect(input).toBeHidden()
    await expect(page.getByTestId('video-submit')).toBeDisabled()
    await shot(page, 'offline')
    expect(await wake(page)).toBe(200)
    await expect(input).toBeVisible()
    await shot(page, 'restored')
    console.log(bench, '恢复', requests)
    await expect(input).toHaveValue(prompt)
    await expect(input).toBeFocused()
    await expect(page.getByTestId('video-model-select')).toHaveValue(IC008_MODELS.full)
    await expect(page.getByTestId('video-reference-asset')).toHaveValue(asset)
    await expect(page.getByTestId('video-reference-role')).toHaveValue('first_frame')
    await expect(page.getByTestId('video-aspect-ratio')).toHaveValue('9:16')
    expect(requests).toEqual(['GET workbench', 'GET workbench', 'GET projects'])
  })
  test(bench + ' 身份待核立即撤销挂在页面外的费用确认，撤权或降级后卸载', async ({ page }) => {
    const requests = await openDraft(page, bench)
    const submit = page.getByTestId('video-submit')
    await submit.click()
    const dialog = page.getByTestId('video-cost-confirm')
    await expect(dialog).toBeVisible()
    const gate = deferred()
    await page.route(
      identity,
      async (route) => {
        await gate.promise
        await route.fallback()
      },
      { times: 1 },
    )
    await page.route(
      '**/workbenches/' + bench + '/projects',
      async (route) => {
        if (bench === 'ic') return route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } })
        const result = await route.fetch()
        const detail = asRecord(await result.json())
        if (!detail || !Array.isArray(detail.projects)) throw Error('缺少项目列表')
        await route.fulfill({
          response: result,
          json: {
            ...detail,
            canWrite: false,
            role: 'viewer',
            projects: detail.projects.map((row: unknown) => ({ ...asRecord(row), canWrite: false })),
          },
        })
      },
      { times: 1 },
    )
    const request = page.waitForRequest(identity)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await request
    await expect(page.getByTestId('video-page')).toBeHidden()
    await expect(submit).toBeDisabled()
    await shot(page, 'pending')
    try {
      await expect.soft(dialog).toHaveCount(0, { timeout: 1000 })
      if (await dialog.isVisible())
        await dialog.getByRole('button', { name: '确认生成', exact: true }).click()
    } finally {
      gate.resolve()
    }
    await expect(page.getByText(/账号或项目权限已变化/u)).toBeVisible()
    await expect(page.getByTestId('video-page')).toHaveCount(0)
    await expect(dialog).toHaveCount(0)
    console.log(bench, '权限变化', requests)
    expect(requests).toEqual(['POST preflight', 'POST quote', 'GET workbench', 'GET projects'])
  })
}

test('IC 在项目复核 503 时撤销费用框，恢复后需重新核价，切号卸载草稿', async ({ page }) => {
  const requests = await openDraft(page, 'ic')
  const submit = page.getByTestId('video-submit')
  const dialog = page.getByTestId('video-cost-confirm')
  await submit.click()
  await expect(dialog).toBeVisible()
  await page.route('**/workbenches/ic/projects', (r) => r.fulfill({ status: 503, json: {} }), { times: 1 })
  expect(await wake(page)).toBe(200)
  await expect(page.getByText(/暂时无法核对视频项目权限/u)).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(submit).toBeDisabled()
  expect(await wake(page)).toBe(200)
  await expect(submit).toBeFocused()
  await expect(page.getByTestId('video-param-prompt')).toHaveValue(prompt)
  await expect(dialog).toHaveCount(0)
  expect(requests).toEqual([
    'POST preflight',
    'POST quote',
    'GET workbench',
    'GET projects',
    'GET workbench',
    'GET projects',
  ])
  await submit.press('Enter')
  await expect(dialog).toBeVisible()
  const other = await page.context().newPage()
  await loginBrowserAccount(other, runtime.services.webBase, runtime.viewerEmail)
  expect(await wake(page)).toBe(200)
  await expect(page.getByText(/账号或项目权限已变化/u)).toBeVisible()
  await expect(page.getByTestId('video-page')).toHaveCount(0)
  await expect(dialog).toHaveCount(0)
  expect(requests.filter((r) => r.startsWith('POST'))).toEqual([
    'POST preflight',
    'POST quote',
    'POST preflight',
    'POST quote',
  ])
})

test('CY 迟到报价不能越过复核，原身份恢复后仍须主动提交', async ({ page }) => {
  const requests = await openDraft(page, 'cy')
  const gate = deferred()
  const started = deferred()
  await page.route(
    '**/video/quote',
    async (route) => {
      const response = await route.fetch()
      started.resolve()
      await gate.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const submit = page.getByTestId('video-submit')
  await submit.click()
  await started.promise
  const late = page.waitForResponse('**/video/quote')
  try {
    expect(await wake(page)).toBe(200)
    await expect(submit).toBeEnabled()
  } finally {
    gate.resolve()
  }
  expect(await (await late).finished()).toBeNull()
  await expect(page.getByTestId('video-cost-confirm')).toHaveCount(0)
  await expect(page.getByTestId('video-task-item')).toHaveCount(0)
  await expect(page.getByTestId('video-param-prompt')).toHaveValue(prompt)
  expect(requests).toEqual(['POST preflight', 'POST quote', 'GET workbench', 'GET projects'])
})
