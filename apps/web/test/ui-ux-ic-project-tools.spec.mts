import { test, expect, type Page, type Locator } from '@playwright/test'
import { login as loginSession } from './support/qa-ica-browser.mts'
import { assignMemberByEmail } from './support/permissions-web-api.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { setRoutes, type Capture } from './support/ic-013-hypit-routes.mts'
import { openHypit, choosePersonalSource } from './support/ic-013-hypit-flow.mts'
import { runPopostLoggedInFlow } from './support/ic-014-popost-browser.mts'
import { setupPopostRuntime, IC014_EMAIL } from './support/ic-014-popost-runtime.mts'
import { openPopostPage, setPopostSceneField } from './support/ic-014-popost-ui.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import {
  bindConfigNodeInUi,
  fillRunItem,
  login,
  openImageWorkflowsPage,
} from './support/ic-006-image-workflow-web-flow.mts'

async function shots(page: Page, stage: string, primary: Locator) {
  for (const width of [390, 820, 1440])
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      if (stage === 'viewer-image-workflows') await expectReadOnlyOrder(page)
      await page.screenshot({
        path: test.info().outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect.soft(primary).toBeInViewport({ timeout: 600 })
    }
}
function watch(page: Page) {
  const writes: string[] = []
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
      writes.push(new URL(request.url()).pathname)
  })
  return writes
}
test('复刻有片时首屏可编辑，切换主题不重复导入和分析', async ({ page }) => {
  const s = await startWebServices()
  try {
    const capture: Capture = { analyze: [], generate: [], lastProfile: '', popostWrites: 0 }
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platformUrl, s.assets.url])
    await setRoutes(page, s.webBase, capture)
    await openHypit(page, s.apiBase, s.webBase, 'project-tools@example.test', '合成海报')
    await choosePersonalSource(page)
    const video = page.getByTestId('hypit-source-video')
    await expect(video).toBeVisible()
    await video.evaluate(async (el: HTMLVideoElement) => {
      await el.play()
      el.pause()
      el.currentTime = 1.2
    })
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => !el.seeking && el.readyState >= 2))
      .toBe(true)
    const brief = page.getByLabel('改编目标')
    await brief.fill('保留节奏，把色块改为海岸日落。')
    const writes = watch(page)
    await shots(page, 'hypit', brief)
    await page.setViewportSize({ width: 390, height: 844 })
    const tools = page.getByRole('link', { name: '分析设置' })
    const upload = page.getByLabel('上传视频')
    const line = await upload.boundingBox()
    const settings = await tools.boundingBox()
    if (!line || !settings) throw new Error('上传视频或分析设置不可见')
    expect(Math.abs(line.y - settings.y)).toBeLessThan(12)
    await expect(page.getByRole('link', { name: '分析设置' })).toBeVisible()
    await page.getByRole('link', { name: '分析设置' }).click()
    await expect(page.getByRole('heading', { name: '分析设置' })).toBeInViewport()
    const speech = page.getByLabel('转写模型')
    await expect(speech).toBeDisabled()
    await page.getByLabel('抽帧间隔').selectOption('original')
    await page.getByLabel('语音转写').selectOption('zh')
    await expect(speech).toBeEnabled()
    await expect(speech).toHaveValue('hypit-speech')
    await page.getByLabel('目标时长（秒）').fill('11')
    await page.setViewportSize({ width: 390, height: 900 })
    await expect(page.getByLabel('抽帧间隔')).toHaveValue('original')
    await expect(page.getByLabel('目标时长（秒）')).toHaveValue('11')
    await expect(page.getByText(/分析可能计费/)).toBeVisible()
    await page.getByLabel('语音转写').selectOption('')
    await expect(speech).toBeDisabled()
    await expect(brief).toHaveValue('保留节奏，把色块改为海岸日落。')
    expect([...writes, ...blocked, ...capture.analyze, ...capture.generate]).toEqual([])
  } finally {
    await s.close()
  }
})
test('分镜预览跟随编辑，切换镜头不会创建工程或发起渲染', async () => {
  const runtime = await setupPopostRuntime()
  try {
    await runPopostLoggedInFlow({
      runtime,
      email: IC014_EMAIL,
      run: async ({ page }) => {
        await openPopostPage(page, runtime)
        const writes = watch(page)
        await setPopostSceneField(page, 0, 'heading', '山间来信')
        await setPopostSceneField(page, 0, 'body', '沿着石阶走到松林尽头。')
        await setPopostSceneField(page, 0, 'visual', runtime.media.visualVersionId)
        await shots(page, 'popost', page.getByTestId('popost-scene-0-heading'))
        const preview = page.getByRole('region', { name: '分镜草稿预览' })
        await expect(preview).toContainText('山间来信')
        const strip = page.getByRole('group', { name: '选择分镜' })
        await expect(strip).toBeVisible()
        const selected = strip.getByRole('button', { pressed: true })
        await expect(selected).toContainText('山间来信')
        await selected.focus()
        await page.keyboard.press('ArrowRight')
        await expect(selected).toBeFocused()
        await expect(preview).toContainText('02 / 02')
        await page.setViewportSize({ width: 390, height: 900 })
        await expect(selected).toBeFocused()
        await page.getByTestId('popost-scene-1-heading').focus()
        await page.keyboard.type('2')
        await expect(preview).toContainText(await page.getByTestId('popost-scene-1-heading').inputValue())
        await preview.getByRole('button', { name: '上一镜' }).click()
        await expect(preview).toContainText('山间来信')
        await expect(page.getByTestId('popost-scene-0-heading')).toBeInViewport({ timeout: 1000 })
        for (let i = 0; i < 5; i++) await page.getByTestId('popost-add-scene-button').click()
        await selected.press('End')
        await expect(preview).toContainText('07 / 07')
        await expect(selected).toBeFocused()
        const previous = preview.getByRole('button', { name: '上一镜' })
        for (let i = 0; i < 6; i++) await previous.click()
        await expect(preview).toContainText('01 / 07')
        await expect(selected).toBeInViewport()
        await expect(page.getByTestId('popost-scene-0-heading')).toBeInViewport()
        await page.getByTestId('popost-scene-6-heading').scrollIntoViewIfNeeded()
        await selected.click()
        await expect(page.getByTestId('popost-scene-0-heading')).toBeInViewport()
        await page.getByRole('link', { name: '最近工程' }).click()
        await expect(page.getByTestId('popost-projects-panel')).toBeInViewport()
        await expect(page.getByTestId('popost-scene-0-heading')).toHaveValue('山间来信')
        expect(writes).toEqual([])
      },
    })
  } finally {
    await runtime.close()
  }
})
test('图片工作流首屏编辑已绑定项目，检查版本不派单', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    await openImageWorkflowsPage(page, s)
    const layout = page.locator('[data-mode="embedded"][data-layout="canvas"]')
    await expect(layout).toHaveAttribute('data-scroll', 'shared')
    await expect(layout.getByRole('region', { name: '模板与画布' })).toBeVisible()
    await expect(layout.getByRole('button', { name: '模板与画布', exact: true })).toHaveCount(0)
    await bindConfigNodeInUi(page, { ...s.syncTemplate, ...s.syncCanvas, templateName: s.syncTemplate.name })
    await fillRunItem(page, 0, '海岸', { subject: '海边的白色灯塔' })
    const writes = watch(page)
    await shots(page, 'workflow', page.getByTestId('image-workflow-item-label-0'))
    const search = page.getByRole('searchbox', { name: '搜索已绑定模板' })
    await expect(search).toBeVisible()
    await search.fill('不存在的模板')
    await expect(page.getByTestId('image-workflow-binding-item')).toHaveCount(0)
    await search.press('Escape')
    await expect(page.getByTestId('image-workflow-binding-item').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const key = page.getByTestId('image-workflow-idempotency-key')
    await expect(key).toBeHidden()
    await page.getByText('本次请求标识', { exact: true }).click()
    await expect(key).toBeVisible()
    await expect(page.getByTestId('image-workflow-item-label-0')).toHaveValue('海岸')
    expect([...blocked, ...writes]).toEqual([])
    expect(
      s.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations'),
    ).toEqual([])
  } finally {
    await s.close()
  }
})

test('只读项目可查看内容，空态不引导上传、渲染或另存', async ({ page }) => {
  const runtime = await setupPopostRuntime()
  try {
    const { services: s, viewer, projectId, workspaceId } = runtime
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [s.platformUrl, s.assets.url])
    await loginSession(page, s.webBase, viewer.cookie)
    const writes = watch(page)
    const open = async (tool: string, ready: Locator) => {
      const path = '/workbench/ic/projects/' + projectId + '/' + tool + '?workspaceId=' + workspaceId
      await page.goto(s.webBase + path, { waitUntil: 'networkidle' })
      await expect(ready).toBeVisible()
      await shots(page, 'viewer-' + tool, page.getByRole('heading', { level: 1 }))
    }
    const byId = (id: string) => page.getByTestId(id)
    await open('hypit', page.getByText('只读项目', { exact: true }))
    await expect.soft(page.getByLabel('上传视频')).toBeHidden({ timeout: 500 })
    await expect.soft(page.getByLabel('授权视频链接')).toBeHidden({ timeout: 500 })
    await expect(page.getByRole('button', { name: '生成复刻方案' })).toBeDisabled()
    await open('popost', byId('popost-renders-empty'))
    await expect(byId('popost-create-button')).toBeDisabled()
    await expect(byId('popost-render-button')).toBeDisabled()
    await expect(page.getByRole('region', { name: '分镜草稿预览' })).toContainText('只读示例')
    expect.soft(await byId('popost-renders-empty').innerText()).toContain('只读示例')
    expect.soft(await page.locator('body').innerText()).not.toMatch(/编辑场景后点击|先保存|先创建|未保存/)
    await open('script-video', byId('script-video-example-scripts'))
    await expect(byId('script-video-example-copy-button')).toBeDisabled()
    await expect(byId('script-video-example-copy-name')).toBeDisabled()
    await expect.soft(byId('script-video-example-copy-box')).toBeHidden({ timeout: 500 })
    await expect(byId('script-video-copy-detail-empty')).toBeVisible()
    expect.soft(await page.locator('body').innerText()).not.toMatch(/另存或选择|需另存|另存个人副本/)
    const summary = page.getByText('示例说明', { exact: true })
    await summary.focus()
    await page.keyboard.press('Enter')
    const description = byId('script-video-example-detail').getByText(/四条合成宠物日常文案/)
    await expect(description).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(description).toBeHidden()
    await expect(summary).toBeFocused()
    expect([...writes, ...blocked]).toEqual([])
  } finally {
    await runtime.close()
  }
})

test('只读项目未绑定模板时不引导绑定或运行', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await login(page, s, s.viewerEmail)
    const writes = watch(page)
    await openImageWorkflowsPage(page, s)
    const layout = page.locator('[data-mode="embedded"][data-layout="canvas"]')
    await expect(layout).toHaveAttribute('data-scroll', 'shared')
    const assets = layout.getByRole('region', { name: '记录与绑定' })
    await expect(assets).toBeVisible()
    await expect(assets.locator('..')).toHaveAttribute('data-collapsible', 'false')
    await expect(layout.getByRole('button', { name: '记录与绑定', exact: true })).toHaveCount(0)
    const main = layout.locator('[data-workspace-main]')
    expect(await main.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible')
    await expect(page.getByTestId('image-workflow-readonly-note')).toBeVisible()
    await expect(page.getByTestId('image-workflow-binding-empty')).toBeVisible()
    await expect(page.getByTestId('image-workflow-error')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '模板与画布（只读）' })).toHaveCount(0)
    for (const id of ['template-select', 'canvas-select', 'node-select', 'bind-button', 'bindings']) {
      await expect(page.getByTestId('image-workflow-' + id)).toHaveCount(0)
    }
    await shots(page, 'viewer-image-workflows', page.getByRole('heading', { level: 1 }))
    expect(await page.locator('body').innerText()).not.toMatch(/请先选择模板|请选择目标画布|请选择已绑定/)
    expect([...writes, ...blocked]).toEqual([])
  } finally {
    await s.close()
  }
})

async function expectReadOnlyOrder(page: Page) {
  for (const id of ['run-history', 'binding-empty', 'run-empty-detail']) {
    const content = page.getByTestId('image-workflow-' + id)
    await expect.soft(content).toBeInViewport({ ratio: 1, timeout: 600 })
  }
}

test('图片工作流撤销编辑权后仍可用键盘查看已绑定版本', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    const role = async (value: string) => assignMemberByEmail(s.apiBase, s.workspaceId, s.viewerEmail, value)
    await login(page, s, s.viewerEmail)
    await openImageWorkflowsPage(page, s)
    await expect(page.getByTestId('image-workflow-bind-button')).toHaveCount(0)
    await role('admin')
    await page.reload({ waitUntil: 'networkidle' })
    const source = { ...s.syncTemplate, ...s.syncCanvas, templateName: s.syncTemplate.name }
    const binding = await bindConfigNodeInUi(page, source)
    await historyWithResult(page, binding, source)
    const writes = watch(page)
    const input = page.getByTestId('image-workflow-item-label-0')
    await input.fill('撤权前的临时草稿')
    await role('viewer')
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.getByTestId('image-workflow-readonly-note')).toBeVisible()
    await expect(input).toHaveCount(0)
    for (const id of [
      'template-select',
      'canvas-select',
      'node-select',
      'bind-button',
      'bindings',
      'composer',
      'run-button',
      'refresh-button',
      'item-check-button',
      'item-cancel-button',
    ]) {
      await expect(page.getByTestId('image-workflow-' + id)).toHaveCount(0)
    }
    await expect(page.getByTestId('image-workflow-binding-item')).toHaveCount(1)
    await expect(page.getByTestId('image-workflow-run-history-item')).toHaveCount(1)
    const selected = page.getByTestId('image-workflow-binding-item').first()
    await shots(page, 'revoked-workflow', selected)
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await readHistoryWithKeyboard(page)
    }
    await selected.focus()
    await page.keyboard.press('Tab')
    const summary = page.getByText('绑定详情', { exact: true })
    await expect(summary).toBeFocused()
    await page.keyboard.press('Enter')
    const digest = page.getByTestId('image-workflow-binding-hash')
    await expect(digest).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(digest).toBeHidden()
    await expect(summary).toBeFocused()
    await expect(selected).toHaveAttribute('aria-pressed', 'true')
    expect([...blocked, ...writes]).toEqual([])
  } finally {
    await s.close()
  }
})

async function historyWithResult(
  page: Page,
  binding: Awaited<ReturnType<typeof bindConfigNodeInUi>>,
  source: { templateId: string; canvasId: string; nodeId: string; name: string },
) {
  const now = '2026-12-26T12:00:00Z'
  const run = {
    bindingId: binding.bindingId,
    canvasVersion: binding.canvasVersion,
    canvasId: source.canvasId,
    nodeId: source.nodeId,
    runId: 'sample-run',
    templateId: source.templateId,
    templateVersion: binding.templateVersion,
    templateName: source.name,
    templateSnapshotHash: binding.snapshotHash,
    config: { kind: 'image', profileKey: 'profile', parameters: {}, references: [] },
    status: 'succeeded',
    createdAt: now,
    updatedAt: now,
    completedAt: now,
    progress: { total: 1, pending: 0, running: 0, succeeded: 1, failed: 0, cancelled: 0 },
    items: [
      {
        itemId: 'one',
        label: '潮汐',
        position: 0,
        variables: { subject: '落日海岸' },
        prompt: '水彩风格的落日海岸',
        parameters: {},
        status: 'succeeded',
        invocation: { invocationId: 'test-invocation', status: 'succeeded' },
        result: {
          registered: [
            { assetId: 'asset', assetName: '海岸海报', version: { versionId: 'v1', sha256: 'a'.repeat(64) } },
          ],
        },
        error: null,
        submittedAt: now,
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ],
  }
  await page.route('**/image-workflows/runs', (route) =>
    route.fulfill({ json: { status: 'ok', runs: [run] } }),
  )
}

async function readHistoryWithKeyboard(page: Page) {
  const history = page.getByTestId('image-workflow-run-history-item')
  const archive = page.getByText('参数、调用与归档版本', { exact: true })
  await expect(history).toHaveAttribute('aria-pressed', 'true')
  await history.focus()
  for (const next of [
    page.getByRole('searchbox', { name: '搜索已绑定模板' }),
    page.getByTestId('image-workflow-binding-item'),
    page.getByText('绑定详情', { exact: true }),
    page.getByText('运行与版本详情', { exact: true }),
    archive,
  ]) {
    await page.keyboard.press('Tab')
    await expect(next).toBeFocused()
    await expect(next).toBeInViewport()
  }
  await archive.press('Enter')
  await expect(page.getByTestId('image-workflow-run-item-variables')).toContainText('落日海岸')
  await expect(page.getByTestId('image-workflow-run-item-registered')).toContainText('海岸海报')
  await archive.press('Enter')
  await expect(archive).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByText('模板版本详情', { exact: true })).toBeFocused()
}
