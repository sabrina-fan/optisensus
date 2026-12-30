import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import {
  ASSERT_LAYOUT,
  BASELINE_CAPTURE,
  CAPTURE_DIR,
  ONLY_SCENARIOS,
  OWNER_SCENARIOS,
  THEMES,
  VIEWPORTS,
  type ImportedBooks,
  type Manifest,
  type RequestLedger,
  type Scenario,
  type VisualScenarioMeta,
} from './ui-cy-knowledge-visual-support.mts'
import { waitForOriginalPageImage } from './ui-cy-knowledge-visual-source.mts'
import type {
  SourcePageFixture,
  auditLayoutPreviewLightbox,
  auditOriginalPageViewer,
} from './ui-cy-knowledge-visual-source.mts'

async function assertOverviewFirstScreen(
  page: Page,
  viewport: (typeof VIEWPORTS)[number],
  longTitle: string,
): Promise<void> {
  const draftTop = await page
    .getByTestId('book-studio-draft')
    .evaluate((node) => Math.round(node.getBoundingClientRect().top))
  expect(draftTop, `${viewport.width}px 首屏应直接进入当前稿件，稿件区顶部为 ${draftTop}px`).toBeLessThan(
    Math.round(viewport.height * 0.65),
  )
  const navFits = await page
    .getByTestId('book-studio-work-nav')
    .evaluate((node) => node.scrollWidth <= node.clientWidth + 1)
  expect(navFits, `${viewport.width}px 分区导航必须完整可见，不得横向裁掉成片入口`).toBe(true)
  await expect(page.getByTestId('book-studio-script-input')).toBeInViewport({ ratio: 1 })
  if (viewport.width <= 820) {
    const quickPreview = page.getByTestId('book-studio-quick-preview')
    await expect(quickPreview).toBeVisible()
    await expect(quickPreview.locator('img')).toBeInViewport({ ratio: 1 })
  } else {
    await expect(page.getByTestId('book-studio-quick-preview')).not.toBeVisible()
    const preview = page.getByTestId('book-studio-layout-preview').first()
    await expect(preview).toBeVisible()
    await expect(preview).toBeInViewport({ ratio: 1 })
  }
  const titleCount = await page.getByTestId('book-studio-workspace').evaluate((root, title) => {
    let count = 0
    for (const element of root.querySelectorAll('h1, h2, h3, h4, strong, p, span, summary, button, a')) {
      if (element.textContent?.trim() !== title) continue
      if ([...element.children].some((child) => child.textContent?.trim() === title)) continue
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none' &&
        element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      ) {
        count++
      }
    }
    return count
  }, longTitle)
  expect(titleCount, '当前书名在首屏主标题之外不应持续重复').toBe(1)
  await expect(page.getByTestId('book-studio-book')).not.toHaveAttribute('open', '')
  await expect(page.getByTestId('book-studio-next-step')).toBeInViewport({ ratio: 1 })
}

type CaptureScenarioInput = {
  page: Page
  scenario: Scenario
  captureDir: string
  assertLayout: boolean
  captured: VisualScenarioMeta[]
}

type CaptureViewportInput = CaptureScenarioInput & {
  viewport: (typeof VIEWPORTS)[number]
  theme: (typeof THEMES)[number]
}

async function prepareCaptureScenario(page: Page, scenario: Scenario): Promise<void> {
  if (!scenario.openOriginalPage) return
  const trigger = page.getByTestId('book-studio-open-source-page')
  await expect(trigger).toBeVisible()
  await trigger.click()
  await waitForOriginalPageImage(page)
}

async function finishCaptureScenario(page: Page, scenario: Scenario): Promise<void> {
  if (!scenario.openOriginalPage) return
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
}

async function scrollCaptureTarget(page: Page, scenario: Scenario): Promise<void> {
  if (scenario.anchor) {
    const target = page.getByTestId(scenario.anchor).first()
    await expect(target).toBeVisible()
    await target.evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }))
  } else {
    await page.evaluate(() => window.scrollTo(0, 0))
  }
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
}

async function captureOverflowDiagnostics(page: Page) {
  return page.evaluate(() => {
    const amount = document.documentElement.scrollWidth - window.innerWidth
    if (amount <= 1) return { amount, offenders: [] as string[], chain: '', workspaceChildren: '' }
    const chain = [
      document.documentElement,
      document.body,
      ...document.querySelectorAll('body > *'),
      ...document.querySelectorAll('[data-testid="book-studio-workspace"]'),
    ]
      .map((node) => {
        const element = node as HTMLElement
        const box = element.getBoundingClientRect()
        const computed = getComputedStyle(element)
        return `${element.tagName.toLowerCase()}[${element.dataset.testid ?? ''}] x=${Math.round(box.x)} width=${Math.round(box.width)} scrollWidth=${element.scrollWidth} display=${computed.display} grid=${computed.gridTemplateColumns} overflowX=${computed.overflowX}`
      })
      .join('；')
    const workspaceChildren = [...document.querySelectorAll('[data-testid="book-studio-workspace"] > *')]
      .map((node) => {
        const element = node as HTMLElement
        const box = element.getBoundingClientRect()
        return `${element.tagName.toLowerCase()}.${String(element.className).split('_').at(-1)}[${element.dataset.testid ?? ''}] x=${Math.round(box.x)} width=${Math.round(box.width)} scrollWidth=${element.scrollWidth}`
      })
      .join('；')
    const offenders = [...document.querySelectorAll('body *')]
      .map((node) => {
        const box = node.getBoundingClientRect()
        if (box.right <= window.innerWidth + 1) return ''
        let ancestor = node.parentElement
        let clipped = false
        while (ancestor && ancestor !== document.body) {
          const overflowX = getComputedStyle(ancestor).overflowX
          if (
            overflowX === 'auto' ||
            overflowX === 'scroll' ||
            overflowX === 'hidden' ||
            overflowX === 'clip'
          ) {
            clipped = true
            break
          }
          ancestor = ancestor.parentElement
        }
        if (clipped) return ''
        const element = node as HTMLElement
        return `${element.tagName.toLowerCase()}#${element.id}.${String(element.className).replace(/\s+/gu, '.')}[${element.dataset.testid ?? ''}] right=${Math.round(box.right)} width=${Math.round(box.width)}`
      })
      .filter(Boolean)
      .slice(0, 8)
    return { amount, offenders, chain, workspaceChildren }
  })
}

async function assertCaptureLayout(page: Page, scenario: Scenario, viewport: number): Promise<void> {
  await expect.soft(page.getByTestId('book-studio-overview')).toBeVisible()
  const overflow = await captureOverflowDiagnostics(page)
  expect
    .soft(
      overflow.amount,
      `${scenario.id} ${viewport}px 不应横向溢出：${overflow.offenders.join('；')}；容器链：${overflow.chain}；工作区子项：${overflow.workspaceChildren}`,
    )
    .toBeLessThanOrEqual(1)
}

async function openCaptureLightbox(page: Page): Promise<void> {
  await page.getByTestId('book-studio-open-layout-preview').first().click()
  await expect(page.getByTestId('book-studio-layout-lightbox')).toBeVisible()
  await expect
    .poll(() =>
      page
        .getByTestId('book-studio-layout-lightbox-image')
        .evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0)
}

async function captureOneViewport(input: CaptureViewportInput): Promise<void> {
  const { page, scenario, viewport, theme, captureDir, assertLayout, captured } = input
  await page.setViewportSize(viewport)
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  await scrollCaptureTarget(page, scenario)
  if (assertLayout) await assertCaptureLayout(page, scenario, viewport.width)
  if (scenario.openLayoutLightbox) await openCaptureLightbox(page)
  const file = `${scenario.id}-${viewport.width}-${theme}.png`
  await page.screenshot({ path: resolve(captureDir, file), animations: 'disabled' })
  captured.push({ id: scenario.id, anchor: scenario.anchor ?? null, viewport, theme, file })
  if (scenario.openLayoutLightbox) {
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('book-studio-layout-lightbox')).toHaveCount(0)
  }
}

async function captureScenario(input: CaptureScenarioInput): Promise<void> {
  const { page, scenario, captureDir, assertLayout, captured } = input
  await prepareCaptureScenario(page, scenario)
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      await captureOneViewport({ page, scenario, viewport, theme, captureDir, assertLayout, captured })
    }
  }
  await finishCaptureScenario(page, scenario)
}

async function captureScenarios(
  page: Page,
  scenarios: readonly Scenario[],
  captureDir: string,
  assertLayout: boolean,
  captured: VisualScenarioMeta[],
): Promise<void> {
  await mkdir(captureDir, { recursive: true })
  const selected = scenarios.filter((entry) => ONLY_SCENARIOS.size === 0 || ONLY_SCENARIOS.has(entry.id))
  for (const scenario of selected) {
    await captureScenario({ page, scenario, captureDir, assertLayout, captured })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
}

type OwnerWorkspace = {
  data: ImportedBooks
  drafts: { firstDraftId: string; secondDraftId: string }
  sourcePageFixture: SourcePageFixture | null
  sourcePageAudit: Awaited<ReturnType<typeof auditOriginalPageViewer>> | null
  layoutPreviewAudit: Awaited<ReturnType<typeof auditLayoutPreviewLightbox>> | null
  financeWrites: number
  confirmPostsWhileDisabled: number
  exportsBeforeBatch: number
  failedRuns: number
  longTitle: string
}

type ReadonlyAudit = {
  readonlyWrites: number
  readonlyOpenImages: number
  afterRevokeImages: number
}

type ManifestInput = {
  owner: OwnerWorkspace
  blocked: string[]
  captured: VisualScenarioMeta[]
  requests: RequestLedger
  batchPostsOnDoubleClick: number
  readonlyAudit: ReadonlyAudit
}

async function captureOwnerScenarios(
  page: Page,
  owner: OwnerWorkspace,
  captured: VisualScenarioMeta[],
): Promise<void> {
  const ownerScenarios = BASELINE_CAPTURE
    ? OWNER_SCENARIOS.filter((scenario) => !scenario.openOriginalPage && !scenario.openLayoutLightbox)
    : OWNER_SCENARIOS
  if (CAPTURE_DIR) {
    await captureScenarios(page, ownerScenarios, CAPTURE_DIR, ASSERT_LAYOUT, captured)
  }
  if (!ASSERT_LAYOUT) return
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport)
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await page.evaluate(async () => {
      window.scrollTo(0, 0)
      await document.fonts.ready
    })
    await assertOverviewFirstScreen(page, viewport, owner.longTitle)
  }
}

function manifestData(owner: OwnerWorkspace): Manifest['data'] {
  const { data } = owner
  return {
    source: data.source,
    derivation:
      data.source === 'optisensus-archive'
        ? '从授权原版导出只读复制未改动的原始 source.pdf 与 pages.json 到私有目录，再通过正式上传入口导入原件；所选长稿书为真实 6 页本，4 本同源真实本共 24 页，另保留归档内 1 本 3 页基线样本以形成 5 本/27 页。没有使用 studioPdf 或其他重排 PDF 替代原件。长书名仅通过图书元数据改写，原书页正文与版式未替换。'
        : '本地合成 PDF 夹具兜底；未读取任何外部实例。',
    provenance:
      data.source === 'synthetic-fallback'
        ? {
            originalBook: '未读取原件',
            originalBookText: '本地生成的六页 PDF',
            archiveBaselineBook: '合成书架样本',
            selectedBook: '第 4 本合成散步手册',
            selectedScript: '合成散步手册第 4 页路线与安全提示',
            simulated: ['五本图书、配音、字幕、排版、成片及批量队列均使用隔离样本'],
          }
        : {
            originalBook:
              'baseline-20261223/run/cy-book-pass/jobs/.book-studio/{c5d4578424e9f0c6,5ec218ab3192c561,5af530e89b8b07c4,8034bcf85cf0fc67}/source.pdf 与 pages.json（4 本均为 6 页原件，source.pdf SHA-256 529c759cb6ed78be27d885da587ea323dbaf1ede4078d7e363a1ec16aab54e4c）',
            originalBookText:
              '所选长稿本直接解析原版 source.pdf 第 4 页，正文为“第四节 规划游览路线 / 从公园入口出发，在第一块路线牌前确定方向，再步行到湖边。带上饮用水，选择安全的路面。”；原作者头为空，长书名仅用于版式压力测试。',
            archiveBaselineBook:
              'baseline-20261223/run/CY-Studio/jobs/.book-studio/487d57dd5aabb4cc/source.pdf 与 pages.json（3 页原件，原文自带 SYNTHETIC / BASELINE 标记，仅作为书架第 5 本，不用于选中稿、前/后图正文或字幕；source.pdf SHA-256 de7b84755c2e00b4789da07db6ec8d9b2e944524ab218a53c56492b59330b729）',
            selectedBook:
              '同任务选中的第 4 本真实 walk 书；长书名“城市公园漫步的 12 个疗愈练习（2026 修订版）”为测试场景改写，非原版元数据。',
            selectedScript:
              '口播文案由原版第 4 页可读正文截取为两句，仍为真实原文；字幕与时间轴由本地隔离模型模拟器按 8.4 秒生成。',
            simulated: [
              '长书名测试元数据',
              '语音与逐词字幕时间轴（本地模型模拟器，0 次外部模型调用）',
              '三套排版预览图与成片产物（本地隔离 Chromium/ffmpeg 渲染与临时存储，书页来自原件 PDF）',
              '批量队列和失败运行（本地隔离后端与模拟器）',
            ],
          },
    books: 5,
    pages: data.pages,
    files: data.files,
  }
}

function manifestCounts(input: ManifestInput): Manifest['counts'] {
  const { owner, readonlyAudit } = input
  return {
    exportsBeforeBatch: owner.exportsBeforeBatch,
    failedRuns: owner.failedRuns,
    batchPostsOnDoubleClick: input.batchPostsOnDoubleClick,
    confirmPostsWhileDisabled: owner.confirmPostsWhileDisabled,
    readonlyWrites: readonlyAudit.readonlyWrites,
    modeAndBillingWrites: owner.financeWrites,
    sourcePageImageGets: owner.sourcePageFixture?.requests.length ?? 0,
    sourcePageImageWrites:
      owner.sourcePageFixture?.requests.filter((entry) => entry.method !== 'GET').length ?? 0,
  }
}

function manifestSourcePage(owner: OwnerWorkspace, readonlyAudit: ReadonlyAudit): Manifest['sourcePage'] {
  const { sourcePageFixture, sourcePageAudit } = owner
  if (!sourcePageFixture || !sourcePageAudit) return null
  return {
    fixture: 'data/source/page-4.jpg',
    fixtureSha256: sourcePageFixture.sha256,
    ...sourcePageAudit,
    readonlyOpenImages: readonlyAudit.readonlyOpenImages,
    afterRevokeImages: readonlyAudit.afterRevokeImages,
  }
}

function buildManifest(input: ManifestInput): Manifest {
  const { owner, blocked, readonlyAudit } = input
  return {
    ticket: 'CY knowledge visual',
    capturedAt: new Date().toISOString(),
    branch: execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim(),
    data: manifestData(owner),
    isolated: {
      database: 'temporary PostgreSQL per run',
      storage: 'temporary local storage per run',
      ports: 'loopback ephemeral ports',
      realModelCalls: 0,
      externalOriginsBlocked: blocked,
    },
    state: {
      selectedBook: owner.longTitle,
      draftRevision: 2,
      draftCount: 2,
      layoutPreviews: 3,
      approvedLayout: 1,
      exports: owner.exportsBeforeBatch,
      queueItems: 3,
      failedRuns: owner.failedRuns,
    },
    counts: manifestCounts(input),
    sourcePage: manifestSourcePage(owner, readonlyAudit),
    layoutPreview: owner.layoutPreviewAudit,
    requests: input.requests,
    scenarios: input.captured,
  }
}

async function writeManifest(input: ManifestInput): Promise<void> {
  if (!CAPTURE_DIR) return
  const manifest = buildManifest(input)
  await writeFile(resolve(CAPTURE_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

export { captureOwnerScenarios, captureScenarios, writeManifest }
