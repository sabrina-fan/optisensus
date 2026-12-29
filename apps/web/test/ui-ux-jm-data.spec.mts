import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { bundleFixture } from '../../api/test/support/bundle-fixtures.mts'
import { flowAdminRequest } from '../../api/test/support/platform-admin-http.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

import { blockExternal } from './support/identity-web-support.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import {
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  reloadAndOpenGenerationTask,
  WEB_GEN_PROFILE,
} from './support/jm-010-generation-web-flow.mts'
import {
  openNarrationGenerationFlow,
  submitFirstNarrationSegment,
  extractTailFrameForSecondSegment,
  submitSecondNarrationSegment,
} from './support/jm-010-generation-web-steps.mts'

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
  await page.goto(
    origin + '/workbench/jm/projects/' + sc.project.id + '/narration?workspaceId=' + sc.group.workspaceId,
  )
  await expect(page.getByTestId('narration-task-new')).toBeEnabled()
}

async function pictures(page: Page, name: string) {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      const drawer = page.getByRole('dialog')
      expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    }
  }
}
async function plan(page: Page) {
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
  await pictures(page, 'drawer')
  await expect(panel.getByLabel('检索预设')).toBeVisible()
  await expect(button('车内侧面')).toHaveCount(0)
  await button('花园').click()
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
  await button('服装').click()
  await button('蓝外套').click()
  await panel.getByLabel('应用到分段').selectOption('1')
  await button('应用到本段').click()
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
  await page.getByRole('radio', { name: '场景带看' }).check()
  await plan(page)
  const panel = page.getByTestId('jm-presets')
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  const outfit = page.getByTestId('tour-plan-outfit-custom-1')
  const first = await page.getByTestId('tour-plan-outfit-0').inputValue()
  await page.getByTestId('tour-plan-notes-1').fill('保留镜头备注')
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  await button('服装').click()
  await button('蓝外套').click()
  await expect(panel.getByLabel('应用到分段')).toBeVisible()
  await panel.getByLabel('应用到分段').selectOption('1')
  await button('应用到本段').click()
  await expect(outfit).toHaveValue('浅蓝外套')
  await expect(panel.getByLabel('应用到分段')).toHaveValue('1')
  await button('场景').click()
  await button('花园').click()
  await panel.getByLabel('应用到分段').selectOption('1')
  await button('应用到本段').click()
  await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue(/保留镜头备注.*第1版花园/su)
  await button('机位').click()
  await button('手持自拍').click()
  await panel.getByLabel('应用到分段').selectOption('1')
  await button('应用到本段').click()
  await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('selfie')
  await page.keyboard.press('Escape')
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', '/tour', 200)
  await page.reload()
  await page.getByTestId('narration-task-item').first().click()
  await expect(outfit).toHaveValue('浅蓝外套')
  await expect(outfit).toBeEditable()
  await expect(page.getByTestId('tour-plan-outfit-0')).toHaveValue(first)
  await expect(page.getByTestId('tour-plan-camera-1')).toHaveValue('selfie')
  await expect(page.getByTestId('tour-plan-notes-1')).toHaveValue(/保留镜头备注.*第1版花园/su)
}
async function saveAll(page: Page) {
  await page.getByRole('radio', { name: '场景带看' }).check()
  await plan(page)
  const notes = page.getByTestId('tour-plan-notes-1')
  await notes.fill('第二段先经过门厅')
  await page.getByTestId('narration-task-name').fill('改名并保存路线')
  await page.getByTestId('narration-task-save').click()
  await expect(page.getByTestId('narration-task-item').filter({ hasText: '改名并保存路线' })).toBeVisible()
  await page.reload()
  await page.getByTestId('narration-task-item').first().click()
  await expect(notes).toHaveValue('第二段先经过门厅')
}
async function checkCamera(page: Page) {
  await page.getByRole('radio', { name: '场景带看' }).check()
  await page.getByTestId('tour-theme').selectOption('coast')
  await plan(page)
  await page.getByTestId('tour-plan-area-0').selectOption('cafe')
  await page.getByTestId('tour-plan-ending-pose-0').selectOption('seated')
  await page.getByTestId('tour-plan-area-1').selectOption('car_inside')
  await page.getByTestId('tour-plan-notes-1').fill('保留车内备注')
  const panel = page.getByTestId('jm-presets')
  const btn = (name: string) => panel.getByRole('button', { name, exact: true })
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  await btn('机位').click()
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
  await page.keyboard.press('Escape')
  await clickAndAwait(page, page.getByTestId('tour-plan-save'), 'PUT', '/tour', 200)
  await page.reload()
  await page.getByTestId('narration-task-item').first().click()
  await expect(notes).toHaveValue(/保留车内备注.*车内侧面/su)
}
async function pools(page: Page) {
  await page.getByRole('radio', { name: '场景带看' }).check()
  await page.getByTestId('tour-theme').selectOption('villa')
  await plan(page)
  await page.getByTestId('tour-plan-area-0').selectOption('pool_edge')
  await page.getByTestId('tour-plan-area-1').selectOption('pool_inside')
  const first = page.getByTestId('tour-plan-camera-0')
  const second = page.getByTestId('tour-plan-camera-1')
  await expect(first).toHaveValue('follow')
  await expect(second).toHaveValue('selfie')
  await expect(first).toBeDisabled()
  await expect(second).toBeDisabled()
  await page.getByRole('button', { name: '选预设', exact: true }).click()
  const panel = page.getByTestId('jm-presets')
  const btn = (name: string) => panel.getByRole('button', { name, exact: true })
  await btn('机位').click()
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
  await expect(panel.getByRole('button', { name: '花园', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('narration-task-scene')).toHaveValue('第1版花园')
}
for (const [name, verify] of [
  ['泳池内外跟随自拍按段约束', pools],
  ['主保存同时保留改名和逐段路线', saveAll],
  ['车内侧面仅作用于车内一段', checkCamera],
  ['一键选款换宽和切主题保留选中且不重发', checkQuick],
  ['直接选用场景，单段套用服装、保存和重开不覆盖其他镜头或人物音色', checkNarration],
  ['带看仅换第二段服装、场景与自拍机位，路线保存重开不丢备注', checkTour],
] as const) {
  test('JM-DATA ' + name, async ({ page }) => {
    const files = bundleFixture()
    try {
      await withAssistant(
        page,
        async (h, origin) => {
          await enter(h, page, origin, files.root)
          await verify(page)
          expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
        },
        { OPTISENSUS_BUNDLE_ROOT: files.root },
      )
    } finally {
      files.close()
    }
  })
}
async function withGeneration(root: string) {
  const previous = process.env.OPTISENSUS_BUNDLE_ROOT
  process.env.OPTISENSUS_BUNDLE_ROOT = root
  try {
    return await startNarrationWebServices({
      budgetProtocol: 'legacy',
      screenshotDir: test.info().outputDir,
      media: true,
      partSizeBytes: 16384,
    })
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_BUNDLE_ROOT
    else process.env.OPTISENSUS_BUNDLE_ROOT = previous
  }
}
function submitted(s: NarrationWebServices) {
  return s.simulator.requests
    .filter((r) => r.method === 'POST')
    .map((r) => r.body as { profileKey?: string; parameters?: { prompt?: string } })
    .filter((b) => b?.profileKey === WEB_GEN_PROFILE && b.parameters?.prompt)
    .map((b) => b.parameters?.prompt)
}
async function applyToSecond(page: Page, group: string, title: string) {
  const panel = page.getByTestId('jm-presets')
  const select = (name: string) => panel.getByRole('button', { name, exact: true })
  await select(group).click()
  await select(title).click()
  await panel.getByLabel('应用到分段').selectOption('1')
  await select('应用到本段').click()
  await expect(panel.getByRole('status')).toContainText('第 2 段')
}
async function verifySubmission(page: Page, s: NarrationWebServices) {
  const id = await openNarrationGenerationFlow(page, s)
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
  await reloadAndOpenGenerationTask(page, s, id)
  await expect(second).toHaveValue(expected)
  await expect(first).toHaveValue(unchanged)
  expect(submitted(s)).toEqual([])
  const panel = page.getByTestId('narration-generation-panel')
  const one = await submitFirstNarrationSegment(page, s, id, panel)
  expect(submitted(s)).toEqual([unchanged])
  await extractTailFrameForSecondSegment(page, s, id, panel, one)
  await submitSecondNarrationSegment(page, s, id)
  expect(submitted(s)).toEqual([unchanged, expected])
}

test('JM-DATA 模拟网关收到第二段三项预设，首段不变，选款与重开零派单', async ({ page }) => {
  const files = bundleFixture()
  try {
    const s = await withGeneration(files.root)
    try {
      await configureSegmentReviewBudgets(s)
      seedGenerationWebProfiles(s)
      await seedGenerationWebUsage(s)
      await publish(files.root, s.ownerUserId, (name, body) =>
        permissionApiRequest(s.apiBase, '/v1/admin/bundles/' + name, { method: 'POST', body, admin: true }),
      )
      const blocked: string[] = []
      await blockExternal(page, s.webBase, blocked, [s.assetsBase])
      await verifySubmission(page, s)
      expect(blocked).toEqual([])
    } finally {
      await s.close()
    }
  } finally {
    files.close()
  }
})
