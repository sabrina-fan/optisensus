import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  applyJm015Library,
  getJm015Task,
  jm015DraftStatus,
  createJm015Task,
} from './support/jm-015-web-flow.mts'
import {
  seedGenerationWebProfiles,
  seedGenerationWebUsage,
  WEB_GEN_PROFILE,
} from './support/jm-010-generation-web-flow.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import { createProject, removeMember } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'

test.describe.configure({ mode: 'serial' })
test.use({ actionTimeout: 10_000, hasTouch: true })

type SourceSegment = { index: number; text: string; duration: number }
type SourceTask = { name: string; script: string; scene: string; speed: number; segments: SourceSegment[] }
const phase = process.env.JM_VISUAL_PHASE ?? 'after'
const outputRoot = process.env.JM_VISUAL_OUTPUT_ROOT
  ? resolve(process.env.JM_VISUAL_OUTPUT_ROOT) + '/'
  : fileURLToPath(new URL('../../../.cache/jm-narration-visual-1229/run/' + phase + '/', import.meta.url))
function sourceTask(): SourceTask {
  const path = process.env.JM_VISUAL_SOURCE_TASK
  if (path) return JSON.parse(readFileSync(path, 'utf8')) as SourceTask
  const lines = Array.from(
    { length: 12 },
    (_, i) => `沿着步道来到第 ${i + 1} 处观景点，记录 Park 2026 的光影变化。`,
  )
  const segments = [0, 6].map((start, i) => ({
    index: i + 1,
    text: lines.slice(start, start + 6).join(''),
    duration: 25,
  }))
  return { name: '步道观察与拍摄', scene: '晴天', speed: 4, script: lines.join(''), segments }
}

let s: NarrationWebServices
let emptyProjectId: string
let exportProjectId: string
let exportTaskId: string
let exportVersion: number
let longTaskId: string
let duplicateTaskId: string
let mixedTaskId: string
let longSegments: string[]
const raw = sourceTask()
function splitLongScript(script: string): string[] {
  const parts = (script.match(/[^。！？；]+[。！？；]?/gu) ?? [script])
    .map((part) => part.trim())
    .filter(Boolean)
  while (parts.length < 12) {
    const candidates = parts
      .map((text, index) => ({ index, at: text.indexOf('，') }))
      .filter((entry) => entry.at > 5 && entry.at < parts[entry.index]!.length - 5)
      .sort((a, b) => parts[b.index]!.length - parts[a.index]!.length)
    const split = candidates[0]
    if (!split) break
    const text = parts[split.index]!
    parts.splice(split.index, 1, text.slice(0, split.at + 1), text.slice(split.at + 1))
  }
  return parts.slice(0, 12)
}

function taskItem(page: Page, id: string): Locator {
  return page.locator(`[data-testid="narration-task-item"][data-task-id="${id}"]`)
}

function createBudgetedTask(input: Record<string, unknown>, projectId = s.projectId) {
  return createJm015Task(
    { ...s, projectId },
    { budget: undefined, budget_cny: { currency: 'CNY', amount: '100' }, ...input },
  )
}
async function openWorkbench(page: Page, projectId = s.projectId): Promise<void> {
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked, [s.assetsBase])
  await loginNarration(page, s)
  await page.goto(`${s.webBase}/workbench/jm?projectId=${projectId}&workspaceId=${s.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('narration-workspace')).toBeVisible()
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
  expect(blocked).toEqual([])
}

async function openTask(page: Page, id: string): Promise<void> {
  const item = taskItem(page, id)
  await expect(item).toBeEnabled()
  await item.click()
  await expect(item).toHaveAttribute('aria-current', 'true')
  await expect(page.getByTestId('narration-task-script')).toBeVisible()
}

function measureEditor() {
  const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect()
  const visible = (box?: DOMRect) =>
    !!box && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight
  const script = document.querySelector('[data-testid="narration-task-script"]')
  const current = rect('select[aria-label="当前分镜"]')
  const preview = rect('[aria-label="分镜预览"]')
  const seventh = rect('textarea[aria-label="分镜 07 台词"]')
  const start = rect('[data-testid="jm-start-project"] small')
  const manage = rect('[data-testid="jm-start-project"] + a')
  return {
    overflowX: document.documentElement.scrollWidth - innerWidth,
    scriptTop: script?.getBoundingClientRect().top,
    scriptRows: script ? script.clientHeight / parseFloat(getComputedStyle(script).lineHeight) : 0,
    save: visible(rect('[data-testid="narration-task-save"]')),
    generate: visible(rect('[data-testid="narration-task-generate"]')),
    headerBottom: rect('[data-testid="narration-editor"] > header')?.bottom,
    currentTop: current?.top,
    previewTop: preview?.top,
    current: visible(current),
    preview: visible(preview),
    seventhEditTop: seventh?.top,
    seventh: visible(seventh),
    linkGap: start && manage && start.bottom > manage.top ? manage.left - start.right : null,
  }
}

function verifyFrame(m: ReturnType<typeof measureEditor>, state: string, width: number, height: number) {
  expect(m.overflowX).toBe(0)
  if (phase !== 'after' || state === 'revoked') return
  expect(m.scriptTop).toBeLessThan(height)
  expect(m.save).toBe(true)
  expect.soft(Math.abs(m.scriptRows - Math.round(m.scriptRows)), '主稿底行完整').toBeLessThan(0.04)
  if (m.linkGap !== null) expect(m.linkGap).toBeGreaterThanOrEqual(4)
  if (width >= 820) expect(m.generate).toBe(true)
  if (width === 390 && !['empty', 'error'].includes(state)) {
    expect(m.current).toBe(true)
    expect(m.preview).toBe(true)
    expect(m.headerBottom).toBeLessThanOrEqual(300)
    expect(m.scriptTop).toBeLessThanOrEqual(450)
    expect(m.currentTop).toBeLessThanOrEqual(400)
    expect(m.previewTop).toBeLessThanOrEqual(450)
  }
  if (['long', 'draft'].includes(state)) expect(m.seventh).toBe(true)
}

async function capture(page: Page, state: string) {
  const metrics = []
  if (['export-2', 'long'].includes(state)) {
    await expect(page.getByTestId('jm-cost-summary')).toContainText('预计')
    if (phase === 'after') await expect(page.getByText('本段暂无视频')).toBeVisible()
  }
  for (const width of [390, 820, 1440]) {
    const height = width === 390 ? 844 : 900
    await page.setViewportSize({ width, height })
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme: theme,
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await page.evaluate(async () => {
        window.scrollTo(0, 0)
        let node = document.querySelector('[data-testid="narration-editor"]')?.parentElement
        while (node) {
          node.scrollTop = 0
          node = node.parentElement
        }
        await document.fonts.ready
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      })
      const frame = await page.evaluate(measureEditor)
      await page.screenshot({
        path: outputRoot + state + '-' + width + '-' + theme + '.png',
        animations: 'disabled',
      })
      metrics.push({ state, width, height, theme, ...frame })
      verifyFrame(frame, state, width, height)
    }
  }
  await writeFile(outputRoot + state + '.metrics.json', JSON.stringify(metrics, null, 2))
}

test.beforeAll(async () => {
  await mkdir(outputRoot, { recursive: true })
  expect(raw.segments, 'two-segment sample').toHaveLength(2)
  const segments = raw.segments.map(({ text, duration }, i) => ({ index: i + 1, text, duration }))
  longSegments = splitLongScript(raw.script)
  expect(longSegments).toHaveLength(12)

  s = await startNarrationWebServices({
    screenshotDir: outputRoot + 'runtime',
    batch: 'jmvisual',
    label: 'JM visual',
  })
  seedGenerationWebProfiles(s)
  await seedGenerationWebUsage(s, { limit: 100_000_000, ratePerSecond: 500_000 })
  const quoted = { currency: 'CNY' as const, amount: '2.500000' }
  s.simulator.setModelCost({
    profileKey: WEB_GEN_PROFILE,
    priceVersion: 'jm-visual-v1',
    estimatedCny: quoted,
    calculatedCny: quoted,
    chargedCny: quoted,
  })
  emptyProjectId = await project('空项目 · 海岸工作台')
  exportProjectId = await project(
    process.env.JM_VISUAL_SOURCE_TASK ? '原导出数据 · 公园口播' : '合成样例 · 步道',
  )
  const original = await createBudgetedTask({ ...base(raw), script: raw.script, segments }, exportProjectId)
  exportTaskId = original.id
  const scope = { ...s, projectId: exportProjectId }
  exportVersion = (await applyJm015Library(scope, original.id, s.authorizedLibraryId)).version
  await seedStress()
})
async function project(name: string) {
  return (await createProject(s.apiBase, s.ownerCookie, s.workspaceId, 'jm', name)).id
}
function base({ name, scene, speed }: SourceTask) {
  return {
    name,
    scene,
    speed,
    modelProfileKey: WEB_GEN_PROFILE,
    modelParameters: { prompt: '按原稿生成连续口播', durationSec: 5 },
  }
}
async function seedStress() {
  const mixed = await createBudgetedTask({
    name: '海岸漫步与花园参观 · Coastal Studios 2026',
    script: '沿海边的小路走向灯塔。\n傍晚回到码头，核对当天的拍摄记录。',
    scene: '阳光照亮公园入口。',
    speed: 4.2,
    segments: [
      { index: 1, text: '沿海边的小路走向灯塔。', duration: 5 },
      { index: 2, text: '傍晚回到码头，核对当天的拍摄记录。', duration: 6 },
    ],
  })
  mixedTaskId = mixed.id

  const { name, scene, speed } = raw
  const make = (lines: string[]) => ({
    script: lines.join('\n'),
    segments: lines.map((text, i) => ({ index: i + 1, text, duration: 5 + (i % 3) })),
  })
  duplicateTaskId = (await createBudgetedTask({ name, scene, speed, ...make(longSegments.slice(0, 2)) })).id
  const long = await createBudgetedTask({ ...base(raw), ...make(longSegments) })
  await applyJm015Library(s, long.id, s.authorizedLibraryId)
  longTaskId = long.id
  await getJm015Task(s, duplicateTaskId)
  await getJm015Task(s, mixedTaskId)
}
test.afterAll(async () => {
  await s?.close()
})

test('视觉基线 · 空项目与错误态', async ({ page }) => {
  await openWorkbench(page, emptyProjectId)
  await expect(page.getByTestId('narration-task-empty')).toBeVisible()
  await expect(page.getByTestId('narration-task-script')).toBeVisible()
  await capture(page, 'empty')

  await page.route(/\/jm\/tasks(?:\?|$)/u, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: '合成任务目录暂不可用' } })
    return route.fallback()
  })
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('narration-load-error')).toBeVisible()
  await capture(page, 'error')
})

test('口播 2 段 · 同任务同状态前后留图', async ({ page }) => {
  await openWorkbench(page, exportProjectId)
  await openTask(page, exportTaskId)
  await expect(page.getByTestId('narration-task-item')).toHaveCount(1)
  await expect(page.getByTestId('narration-task-script')).toHaveValue(raw.script)
  await expect(page.getByTestId('narration-task-name')).toHaveValue(raw.name)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v' + exportVersion)
  await expect(page.getByLabel('分镜 01 台词')).toHaveValue(raw.segments[0]!.text)
  await expect(page.getByLabel('分镜 02 台词')).toHaveValue(raw.segments[1]!.text)
  await page.getByRole('button', { name: /^预览第 2 段/u }).click()
  await expect(page.getByRole('button', { name: /^预览第 2 段/u })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('jm-preview-line')).toHaveText(raw.segments[1]!.text)
  await capture(page, 'export-2')
  if (phase === 'after') {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '试看本段' }).press('Enter')
    await expect(page.getByRole('button', { name: '查看人物参考' })).toBeVisible()
    await capture(page, 'expanded')
  }
})

test('长稿第 7 段、同名侧栏、草稿恢复、保存重开与费用零额外派单', async ({ page }) => {
  await openWorkbench(page)
  const generationPosts: string[] = []
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/(?:generate|generation|submit|reserve|remake)(?:\/|$)/u.test(new URL(request.url()).pathname)
    )
      generationPosts.push(request.url())
  })
  await openTask(page, longTaskId)
  const versionBefore = (await getJm015Task(s, longTaskId)).version
  const taskNames = page.locator('[data-testid="narration-task-item"] strong')
  expect((await taskNames.allTextContents()).filter((name) => name === raw.name)).toHaveLength(2)
  await expect(taskItem(page, longTaskId)).toHaveAttribute('data-kind', 'narration')
  await expect(taskItem(page, duplicateTaskId)).toBeAttached()
  await expect(taskItem(page, mixedTaskId)).toBeAttached()

  const seventh = page.getByRole('button', { name: /^预览第 7 段/u })
  await seventh.click()
  await expect(seventh).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('jm-preview-line')).toHaveText(longSegments[6]!)
  await capture(page, 'long')

  const inlineSeventh = page.getByLabel('分镜 07 台词')
  await expect(inlineSeventh).toHaveValue(longSegments[6]!)
  expect(submitOperationCount(s)).toBe(0)
  expect(invocations()).toHaveLength(0)
  const draftEdit = longSegments[6]! + ' 草稿保留标记'
  const draftSaved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/jm/tasks/${longTaskId}/draft`),
  )
  await inlineSeventh.fill(draftEdit)
  expect((await draftSaved).status()).toBe(200)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'backed_up')
  await capture(page, 'draft')

  await page.reload({ waitUntil: 'networkidle' })
  await openTask(page, longTaskId)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'restored')
  await expect(page.getByLabel('分镜 07 台词')).toHaveValue(draftEdit)

  await saveAndCheck(page, versionBefore, draftEdit)
  await expect.poll(() => submitOperationCount(s)).toBe(0)
  expect(invocations()).toHaveLength(0)
  expect(generationPosts).toEqual([])
})

test('只读与撤权 · 查看态和失权态同场景留图', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked, [s.assetsBase])
  await login(page, s.webBase, s.viewerCookie)
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/api/workbench/')) writes.push(request.method())
  })
  await page.goto(`${s.webBase}/workbench/jm?projectId=${s.projectId}&workspaceId=${s.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(taskItem(page, longTaskId)).toBeEnabled()
  await expect(page.getByText('选择任务查看作品')).toBeVisible()
  await expect(page.getByText('只读查看')).toBeVisible()
  await openTask(page, longTaskId)
  await expect(page.getByLabel('分镜 07 台词')).toBeDisabled()
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await capture(page, 'readonly')

  await removeMember(s.apiBase, s.ownerCookie, s.workspaceId, s.viewerUserId)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: '无权访问该工作台' })).toBeVisible()
  await capture(page, 'revoked')
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})

async function saveAndCheck(page: Page, versionBefore: number, draftEdit: string) {
  const saveRequests: string[] = []
  let releaseSave!: () => void
  const saveGate = new Promise<void>((resolve) => {
    releaseSave = resolve
  })
  await page.route(new RegExp(`/jm/tasks/${longTaskId}$`, 'u'), async (route) => {
    if (route.request().method() === 'PUT') {
      saveRequests.push(new URL(route.request().url()).pathname)
      await saveGate
    }
    await route.fallback()
  })
  const save = page.getByTestId('narration-task-save')
  await expect(save).toBeEnabled()
  await save.click()
  await expect.poll(() => saveRequests.length).toBe(1)
  await expect(save).toBeDisabled()
  await save.evaluate((element) => (element as HTMLButtonElement).click())
  releaseSave()
  await expect(page.getByTestId('narration-task-version')).toHaveText('v' + (versionBefore + 1))
  expect(saveRequests).toHaveLength(1)
  await capture(page, 'saved')

  await page.reload({ waitUntil: 'networkidle' })
  await openTask(page, longTaskId)
  await expect(jm015DraftStatus(page)).toHaveAttribute('data-state', 'idle')
  await expect(page.getByLabel('分镜 07 台词')).toHaveValue(draftEdit)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v' + (versionBefore + 1))
  await expect(page.getByTestId('jm-cost-summary')).toContainText('预计')

  await page.getByRole('button', { name: /^预览第 7 段/u }).click()
  const receiptTrigger = page.getByRole('button', { name: /^第 7 段回执/u })
  await receiptTrigger.click()
  const drawer = page.getByRole('dialog', { name: '中断恢复与分段生成' })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByTestId('narration-generation-segment-7')).toBeVisible()
  await expect(drawer.getByTestId('jm-price-7')).toContainText(/第 ?7 段|本段/u)
  await capture(page, 'fee-confirm')
  await page.keyboard.press('Escape')
  await expect(receiptTrigger).toBeFocused()
}

function invocations() {
  return s.simulator.requests.filter(
    (r) => r.method === 'POST' && r.path.startsWith('/v1/models/invocations'),
  )
}
