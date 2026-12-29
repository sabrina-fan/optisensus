import { asRecord } from '../lib/identity-client.ts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import * as reviewFlow from './support/jm-013-segment-review-web-flow.mts'

import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

import { blockExternal } from './support/identity-web-support.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import * as web from './support/jm-001-narration-web-services.mts'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import * as generation from './support/jm-010-generation-web-flow.mts'
import * as steps from './support/jm-010-generation-web-steps.mts'

type Admin = (name: string, body: object) => Promise<{ status: number; body: unknown }>
async function publish(root: string, owner: string, admin: Admin) {
  const release = execFileSync('python3', ['-B', '-m', 'tools.bundle_release.test_jm', root, owner, '1'], {
    cwd: resolve('../..'),
    encoding: 'utf8',
    timeout: 10000,
  }).trim()
  const preview = await admin('preflight', { release })
  expect(preview.status).toBe(200)
  const { digest } = preview.body as { digest: string }
  expect((await admin('publish', { release, digest, targetUserId: owner })).status).toBe(201)
}
async function enter(h: Harness, page: Page, origin: string, root: string) {
  const sc = await h.scenario('jm-style', 'jm')
  const owner = sc.group.account.userId
  const admin = (name: string, body: object) =>
    flowAdminRequest(h.context(), '/v1/admin/bundles/' + name, { method: 'POST', body })
  await publish(root, owner, admin)
  await login(page, origin, sc.group.account.cookie)
  const path = `/workbench/jm/projects/${sc.project.id}/narration`
  await page.goto(origin + path + '?workspaceId=' + sc.group.workspaceId)
  await expect(page.getByTestId('narration-task-new')).toBeEnabled()
}

async function pictures(page: Page, name: string) {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      const path = test.info().outputPath(`${name}-${width}-${colorScheme}.png`)
      await page.screenshot({ path, animations: 'disabled' })
      const drawers = page.getByRole('dialog')
      await expect(drawers).toHaveCount(name === 'review-dialog' ? 2 : 1)
      for (const drawer of await drawers.all())
        expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    }
  }
}
async function plan(page: Page, theme?: string) {
  if (theme) await page.getByRole('radio', { name: '场景带看' }).check()
  if (theme && theme !== 'factory') await page.getByTestId('tour-theme').selectOption(theme)
  const field = (key: string) => page.getByTestId('narration-' + key)
  await field('task-name').fill('海边的一天')
  await field('task-script').fill(
    '清晨沿着海岸出发，太阳刚刚升起，几只海鸟飞过蓝色的水面。午后我们穿过山林来到小镇，沿着河岸走向码头。傍晚潮水慢慢退了，沙滩上露出了许多漂亮的贝壳。抬头远望，灯塔已经亮起，白色的塔身映在了海面上。',
  )
  await field('task-speed').fill('2')
  await clickAndAwait(page, field('task-save'), 'POST', '/jm/tasks', 201)
  await clickAndAwait(page, field('plan'), 'POST', '/plan', 200)
  await expect(field('prompt-text-2')).toBeEditable()
}
async function checkNarration(page: Page) {
  const panel = page.getByTestId('jm-presets')
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  const tool = page.getByRole('button', { name: '使用模板', exact: true })
  await tool.click()
  await expect(panel.getByLabel('检索预设')).toBeVisible()
  await expect(button('车内侧面')).toHaveCount(0)
  await button('花园').click()
  const image = panel.getByRole('img', { name: '花园', exact: true })
  await image.evaluate((el: HTMLImageElement) => el.decode())
  await pictures(page, 'drawer')
  await button('选用并留存此版本').click()
  await expect(panel.getByRole('status')).toContainText('已选用')
  await page.keyboard.press('Escape')
  await expect(tool).toBeFocused()
  await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
  await plan(page)
  const first = page.getByTestId('narration-prompt-text-1')
  const second = page.getByTestId('narration-prompt-text-2')
  const original = await first.inputValue()
  await second.fill('保留手写镜头')
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  await applyToSecond(page, '服装', '蓝外套')
  await expect(second).toHaveValue(/保留手写镜头.*浅蓝外套/su)
  await pictures(page, 'chosen')
  await page.keyboard.press('Escape')
  await expect(first).toHaveValue(original)
  await expect(page.getByTestId('narration-wardrobe')).toHaveValue('')
  await expect(page.getByTestId('narration-task-media')).toContainText('尚未套用')
  await page.getByTestId('narration-task-save').click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await page.reload()
  await page.getByTestId('narration-task-item').filter({ hasText: '海边的一天' }).click()
  await expect(second).toHaveValue(/保留手写镜头.*浅蓝外套/su)
  await expect(second).toBeEditable()
  await expect(first).toHaveValue(original)
}
async function checkTour(page: Page) {
  await plan(page, 'factory')
  const panel = page.getByTestId('jm-presets')
  const outfit = page.getByTestId('tour-plan-outfit-custom-1')
  const first = await page.getByTestId('tour-plan-outfit-0').inputValue()
  await page.getByTestId('tour-plan-notes-1').fill('保留镜头备注')
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  await applyToSecond(page, '服装', '蓝外套')
  await expect(outfit).toHaveValue('浅蓝外套')
  await expect(panel.getByLabel('应用到分段')).toHaveValue('1')
  await applyToSecond(page, '场景', '花园')
  await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue(/保留镜头备注.*第1版花园/su)
  await applyToSecond(page, '机位', '手持自拍')
  await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('selfie')
  await saveRoute(page)
  await expect(outfit).toHaveValue('浅蓝外套')
  await expect(outfit).toBeEditable()
  await expect(page.getByTestId('tour-plan-outfit-0')).toHaveValue(first)
  await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('selfie')
  await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue(/保留镜头备注.*第1版花园/su)
}
async function saveAll(page: Page) {
  await plan(page, 'factory')
  const notes = page.getByTestId('tour-plan-notes-1')
  await notes.fill('第二段先经过门厅')
  const prompt = page.getByTestId('narration-prompt-text-2')
  await prompt.fill('保留第二段手稿')
  await page.getByTestId('narration-task-name').fill('改名并保存路线')
  await page.route('**/jm/tasks/*', (r) => r.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.getByTestId('narration-task-save').click()
  await expect(page.getByTestId('narration-notice')).toContainText('路线已保存')
  await page.getByTestId('narration-task-save').click()
  await expect(page.getByTestId('narration-task-item').filter({ hasText: '改名并保存路线' })).toBeVisible()
  await page.reload()
  await page.getByTestId('narration-task-item').first().click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  await expect(prompt).toHaveValue('保留第二段手稿')
  await expect(notes).toHaveValue('第二段先经过门厅')
  await checkReceipt(page, true)
}
async function checkCamera(page: Page) {
  await plan(page, 'coast')
  await page.getByTestId('tour-plan-area-0').selectOption('cafe')
  await page.getByTestId('tour-plan-ending-pose-0').selectOption('seated')
  await page.getByTestId('tour-plan-area-1').selectOption('car_inside')
  await page.getByTestId('tour-plan-notes-1').fill('保留车内备注')
  const { panel, btn } = await cameras(page)
  await expect(btn('车内侧面')).toBeVisible()
  await btn('车内侧面').click()
  await expect(btn('应用到本段')).toBeDisabled()
  await expect(panel).toContainText('仅车内区域支持')
  await panel.getByLabel('应用到分段').selectOption('1')
  await btn('应用到本段').click()
  const notes = page.getByTestId('tour-plan-notes-1')
  await expect(notes).toHaveValue(/保留车内备注.*车内侧面/su)
  await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('follow')
  await expect(page.getByTestId('tour-plan-notes-0')).not.toHaveValue(/车内侧面/u)
  await saveRoute(page)
  await expect(notes).toHaveValue(/保留车内备注.*车内侧面/su)
}
async function pools(page: Page) {
  await plan(page, 'villa')
  await page.getByTestId('tour-plan-area-0').selectOption('pool_edge')
  await page.getByTestId('tour-plan-area-1').selectOption('pool_inside')
  const first = page.getByTestId('tour-plan-camera-0')
  const second = page.getByTestId('tour-plan-camera-1')
  await expect(first).toHaveValue('follow')
  await expect(second).toHaveValue('selfie')
  await expect(first).toBeDisabled()
  await expect(second).toBeDisabled()
  const { panel, btn } = await cameras(page)
  await expect(btn('固定机位')).toHaveCount(0)
  await btn('手持自拍').click()
  await expect(btn('应用到本段')).toBeDisabled()
  await expect(panel).toContainText('泳池边仅支持跟随他拍')
  await panel.getByLabel('应用到分段').selectOption('1')
  await expect(btn('应用到本段')).toBeEnabled()
  await expect(panel).toContainText('泳池内仅支持手持自拍')
  await page.keyboard.press('Escape')
  await page.getByTestId('tour-plan-area-1').selectOption('pool_seated')
  await second.selectOption('follow')
  await expect(first).toHaveValue('follow')
  await expect(second).toHaveValue('follow')
}
async function checkQuick(page: Page) {
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  const panel = page.getByTestId('jm-presets')
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/bundles') && !r.url().includes('/media/')) requests.push(r.method())
  })
  const quick = panel.getByRole('button', { name: '直接选用花园' })
  await expect(quick).toBeVisible()
  await quick.press('Enter')
  await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
  const snapshot = requests.slice()
  await pictures(page, 'quick')
  expect(requests).toEqual(snapshot)
  const garden = panel.getByRole('button', { name: '花园', exact: true })
  await expect(garden).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
}
const studio = test.extend<{ s: web.NarrationWebServices; bundle: { page: Page; root: string } }>({
  bundle: async ({ page }, use) => {
    const files = bundleFixture()
    try {
      await use({ page, root: files.root })
    } finally {
      files.close()
    }
  },
  s: async ({ bundle: { page, root } }, use) => {
    const previous = process.env.OPTISENSUS_BUNDLE_ROOT
    process.env.OPTISENSUS_BUNDLE_ROOT = root
    const media = { screenshotDir: test.info().outputDir, media: true, partSizeBytes: 16384 }
    const blocked: string[] = []
    let s: web.NarrationWebServices | undefined
    try {
      s = await web.startNarrationWebServices({ ...media, budgetProtocol: 'legacy' })
      await blockExternal(page, s.webBase, blocked, [s.assetsBase])
      await use(s)
      expect(blocked).toEqual([])
    } finally {
      if (previous === undefined) delete process.env.OPTISENSUS_BUNDLE_ROOT
      else process.env.OPTISENSUS_BUNDLE_ROOT = previous
      await s?.close()
    }
  },
})
for (const [name, verify] of [
  ['泳池内外跟随自拍按段约束', pools],
  ['主保存同时保留改名和逐段路线', saveAll],
  ['车内侧面仅作用于车内一段', checkCamera],
  ['一键选款换宽和切主题保留选中且不重发', checkQuick],
  ['直接选用场景，单段套用服装、保存和重开不覆盖其他镜头或人物音色', checkNarration],
  ['带看仅换第二段服装、场景与自拍机位，路线保存重开不丢备注', checkTour],
] as const) {
  studio('JM-DATA ' + name, async ({ bundle: { page, root } }) => {
    const run = async (h: Harness, origin: string) => {
      await enter(h, page, origin, root)
      await verify(page)
      expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
    }
    await withAssistant(page, run, { OPTISENSUS_BUNDLE_ROOT: root })
  })
}
function submitted(s: web.NarrationWebServices) {
  return s.simulator.requests
    .filter((r) => r.method === 'POST')
    .map((r) => r.body as { profileKey?: string; parameters?: { prompt?: string } })
    .filter((b) => b?.profileKey === generation.WEB_GEN_PROFILE && b.parameters?.prompt)
    .map((b) => b.parameters?.prompt)
}
async function applyToSecond(page: Page, group: string, title: string) {
  const panel = page.getByTestId('jm-presets')
  const select = (name: string) => panel.getByRole('button', { name, exact: true })
  await select(group).click()
  await select(title).click()
  await expect(panel.getByLabel('应用到分段')).toBeVisible()
  await panel.getByLabel('应用到分段').selectOption('1')
  await select('应用到本段').click()
  await expect(panel.getByRole('status')).toContainText('第 2 段')
}
async function verifySubmission(page: Page, s: web.NarrationWebServices) {
  const id = await steps.openNarrationGenerationFlow(page, s)
  const first = page.getByTestId('narration-prompt-text-1')
  const second = page.getByTestId('narration-prompt-text-2')
  const unchanged = await first.inputValue()
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  await applyToSecond(page, '服装', '蓝外套')
  await applyToSecond(page, '场景', '花园')
  await applyToSecond(page, '机位', '手持自拍')
  await page.keyboard.press('Escape')
  const expected = await second.inputValue()
  expect(expected).toContain('服装：浅蓝外套\n场景：第1版花园\n机位：手持自拍')
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'PUT', '/jm/tasks/' + id, 200)
  await generation.reloadAndOpenGenerationTask(page, s, id)
  await expect(second).toHaveValue(expected)
  await expect(first).toHaveValue(unchanged)
  expect(submitted(s)).toEqual([])
  const panel = page.getByTestId('narration-generation-panel')
  const one = await steps.submitFirstNarrationSegment(page, s, id, panel)
  expect(submitted(s)).toEqual([unchanged])
  await steps.extractTailFrameForSecondSegment(page, s, id, panel, one)
  await steps.submitSecondNarrationSegment(page, s, id)
  expect(submitted(s)).toEqual([unchanged, expected])
}

const gatewayCase = 'JM-DATA 模拟网关收到第二段三项预设，首段不变，选款与重开零派单'
studio(gatewayCase, async ({ bundle: { page, root }, s }) => {
  await configureSegmentReviewBudgets(s)
  generation.seedGenerationWebProfiles(s)
  await generation.seedGenerationWebUsage(s)
  await publish(root, s.ownerUserId, (name, body) =>
    permissionApiRequest(s.apiBase, '/v1/admin/bundles/' + name, { method: 'POST', body, admin: true }),
  )
  await verifySubmission(page, s)
})
async function cancelReview(page: Page) {
  const review = page.getByRole('button', { name: '复核片段', exact: true })
  await review.press('Enter')
  const outer = page.getByRole('dialog', { name: '复核片段' })
  const open = page.getByTestId('segment-confirm-button-1')
  const dialog = page.getByTestId('segment-confirm-dialog-1')
  const cancel = page.getByTestId('segment-confirm-cancel-1')
  await open.press('Enter')
  await expect(dialog).toBeVisible()
  const version = await page.getByTestId('segment-card-1').getAttribute('data-active-version-id')
  expect(version).toBeTruthy()
  await expect(dialog).toHaveAttribute('data-version-id', version!)
  await expect(cancel).toBeFocused()
  await pictures(page, 'review-dialog')
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('segment-confirm-submit-1')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(outer).toBeVisible()
  await expect(open).toBeFocused()
  await open.press('Space')
  await cancel.click()
  await expect(open).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(review).toBeFocused()
  await expect(page.getByRole('button', { name: '预览第 2 段' })).toHaveAttribute('aria-pressed', 'true')
}
studio('JM-013 复核二层取消与回执按原段返回，不确认不派单', async ({ page, s }) => {
  await loginNarration(page, s)
  const segments = [reviewFlow.LINE, reviewFlow.LINE]
  const id = await reviewFlow.createSegmentReviewTask(s, { name: '第二段试听', segments })
  await reviewFlow.uploadSegmentViaApi(s, id, 1, reviewFlow.wavBytes(180, 2.4), '试听.mp4')
  await page.route('**/tasks/' + id + '/segment-reviews', async (route) => {
    const response = await route.fetch()
    const json = asRecord(await response.json())
    const segment = asRecord(Array.isArray(json?.segments) ? json.segments[1] : undefined)
    if (!segment || segment.state !== 'unreviewed') throw new Error('第二段须为已上传且未复核的片段')
    segment.state = 'passed'
    await route.fulfill({ response, json })
  })
  await openNarrationPage(page, s, true)
  await reviewFlow.openSegmentReviewTask(page, s, id)
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/tasks/' + id)) writes.push(r.method())
  })
  await page.getByRole('button', { name: '预览第 2 段' }).press('Enter')
  await cancelReview(page)
  await checkReceipt(page, false)
  expect(writes).toEqual([])
})
async function checkReceipt(page: Page, tour: boolean) {
  const line = page.getByRole('button', { name: '预览第 2 段' })
  await line.press('Enter')
  const receipt = page.getByRole('button', { name: '第 2 段回执' })
  await receipt.press('Enter')
  await expect(page.getByTestId('narration-generation-segment-2')).toHaveAttribute('aria-current', 'true')
  await expect(page.getByTestId('narration-generation-submit-2')).toBeDisabled()
  await expect(page.getByTestId('jm-price-2')).toContainText('请先选择可用模型')
  if (tour) await checkTourRemake(page)
  await page.keyboard.press('Escape')
  await expect(receipt).toBeFocused()
  await expect(line).toHaveAttribute('aria-pressed', 'true')
}
async function checkTourRemake(page: Page) {
  const reads: string[] = []
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/generation/remake-preview'))
      reads.push(new URL(request.url()).searchParams.get('segmentIndex') ?? '')
    if (request.url().includes('/generation/') && request.method() !== 'GET') writes.push(request.method())
  })
  await page.getByTestId('narration-generation-remake-preview-2').click()
  const preview = page.getByTestId('narration-remake-preview-2')
  await expect(preview).toHaveAttribute('data-eligible', 'false')
  await expect(page.getByTestId('narration-remake-confirm-2')).toBeDisabled()
  await expect(page.getByTestId('narration-remake-preview-1')).toHaveCount(0)
  await page.getByTestId('narration-remake-cancel-2').click()
  await expect(preview).toHaveCount(0)
  expect(reads).toEqual(['2'])
  expect(writes).toEqual([])
}

async function cameras(page: Page) {
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  const panel = page.getByTestId('jm-presets')
  const btn = (name: string) => panel.getByRole('button', { name, exact: true })
  await btn('机位').click()
  return { panel, btn }
}

async function saveRoute(page: Page) {
  await page.keyboard.press('Escape')
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', '/tour', 200)
  await page.reload()
  await page.getByTestId('narration-task-item').first().click()
}
