import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page, type TestInfo } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import type { BaselineTheme, BaselineViewport } from './ui-001-catalog.mts'
import { captureFocusOrder } from './ui-001-keyboard-audit.mts'
import { assertPageHealthy } from './ui-001-layout-audit.mts'

export type VisualScenario = {
  scenarioId: string
  page: string
  pageLabel: string
  state: string
  theme: BaselineTheme
  viewport: BaselineViewport
}

export type BaselineRecord = {
  ticket: 'UI-001'
  scenarioId: string
  page: string
  pageLabel: string
  state: string
  theme: BaselineTheme
  viewport: BaselineViewport
  aria: string
  focusOrder: string[]
}

type BaselineMetadata = {
  ticket: 'UI-001'
  platform: string
  scenarios: Record<string, BaselineRecord>
}

export const UI001_BASELINE_ROOT = resolve(root, 'apps/web/test/visual-baselines/ui-001')
export const UI001_PLATFORM_DIR = resolve(UI001_BASELINE_ROOT, process.platform)
export const UI001_METADATA_PATH = resolve(UI001_PLATFORM_DIR, 'metadata.json')
export const UI001_DIFF_REPORT_DIR = resolve(root, '.cache/ui-001')

function normalizeDynamic(text: string): string {
  return text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/giu, '<uuid>')
}

export async function prepareBaselineView(page: Page, scenario: VisualScenario): Promise<void> {
  await page.setViewportSize({ width: scenario.viewport.width, height: scenario.viewport.height })
  await page.emulateMedia({ colorScheme: scenario.theme })
}

export async function prepareUi001BaselineRun(): Promise<void> {
  if (process.env.UI001_UPDATE_BASELINE !== '1') return
  await mkdir(UI001_PLATFORM_DIR, { recursive: true })
  const empty: BaselineMetadata = { ticket: 'UI-001', platform: process.platform, scenarios: {} }
  await writeFile(UI001_METADATA_PATH, `${JSON.stringify(empty, null, 2)}\n`, 'utf8')
}

async function readMetadata(): Promise<BaselineMetadata> {
  const text = await readFile(UI001_METADATA_PATH, 'utf8')
  return JSON.parse(text) as BaselineMetadata
}

async function mergeMetadataRecord(record: BaselineRecord): Promise<void> {
  const metadata = await readMetadata()
  metadata.scenarios[record.scenarioId] = record
  const sorted = Object.fromEntries(
    Object.entries(metadata.scenarios).sort(([left], [right]) => left.localeCompare(right)),
  )
  const next: BaselineMetadata = { ...metadata, scenarios: sorted }
  await writeFile(UI001_METADATA_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
}

type VisualDiffKind = 'screenshot' | 'metadata'

type VisualDiffEntry = {
  ticket: 'UI-001'
  kind: VisualDiffKind
  scenarioId: string
  page: string
  pageLabel: string
  state: string
  theme: BaselineTheme
  viewport: BaselineViewport
  baselinePng: string
  outputDir: string
  error: string
}

async function recordVisualDiff(
  scenario: VisualScenario,
  info: TestInfo,
  error: unknown,
  kind: VisualDiffKind,
): Promise<void> {
  const entry: VisualDiffEntry = {
    ticket: 'UI-001',
    kind,
    scenarioId: scenario.scenarioId,
    page: scenario.page,
    pageLabel: scenario.pageLabel,
    state: scenario.state,
    theme: scenario.theme,
    viewport: scenario.viewport,
    baselinePng: resolve(UI001_PLATFORM_DIR, `${scenario.scenarioId}.png`),
    outputDir: info.outputDir,
    error: error instanceof Error ? error.message : String(error),
  }
  await mkdir(UI001_DIFF_REPORT_DIR, { recursive: true })
  const reportPath = resolve(UI001_DIFF_REPORT_DIR, 'visual-diff-report.json')
  let entries: VisualDiffEntry[] = []
  try {
    entries = JSON.parse(await readFile(reportPath, 'utf8')) as VisualDiffEntry[]
  } catch {
    entries = []
  }
  entries.push(entry)
  await writeFile(reportPath, `${JSON.stringify(entries, null, 2)}\n`, 'utf8')
  await info.attach(`UI-001-diff-${scenario.scenarioId}`, {
    body: JSON.stringify(entry, null, 2),
    contentType: 'application/json',
  })
}

export async function captureUi001Baseline(
  page: Page,
  info: TestInfo,
  scenario: VisualScenario,
): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  await expect(page.locator('html')).toHaveAttribute('data-theme', scenario.theme)
  const label = `${scenario.pageLabel} / ${scenario.state} / ${scenario.theme} / ${scenario.viewport.width}px`
  await assertPageHealthy(page, label, scenario.theme)

  const aria = normalizeDynamic(await page.locator('body').ariaSnapshot())
  await page.evaluate(() => window.scrollTo(0, 0))

  try {
    await expect(page).toHaveScreenshot(scenario.scenarioId, { fullPage: true, animations: 'disabled' })
  } catch (error) {
    await recordVisualDiff(scenario, info, error, 'screenshot')
    throw new Error(
      `[UI-001] 视觉基线不一致：工单 UI-001 / 页面 ${scenario.page}（${scenario.pageLabel}）/ 状态 ${scenario.state} / ${scenario.theme} / ${scenario.viewport.width}px / 场景 ${scenario.scenarioId}，基线目录 ${UI001_PLATFORM_DIR}`,
      { cause: error },
    )
  }

  const focusOrder = await captureFocusOrder(page)
  const record: BaselineRecord = {
    ticket: 'UI-001',
    scenarioId: scenario.scenarioId,
    page: scenario.page,
    pageLabel: scenario.pageLabel,
    state: scenario.state,
    theme: scenario.theme,
    viewport: scenario.viewport,
    aria,
    focusOrder,
  }

  if (process.env.UI001_UPDATE_BASELINE === '1') {
    await mergeMetadataRecord(record)
    return
  }

  let baseline: BaselineRecord | undefined
  try {
    baseline = (await readMetadata()).scenarios[scenario.scenarioId]
  } catch (error) {
    throw new Error(
      `[UI-001] 缺少可访问名称/焦点基线：${label}（${UI001_METADATA_PATH}）。首次锁定需人工核对截图后使用 UI001_UPDATE_BASELINE=1 与 --update-snapshots 重新生成。`,
      { cause: error },
    )
  }
  if (!baseline) {
    throw new Error(`[UI-001] 缺少可访问名称/焦点基线：${label}（${UI001_METADATA_PATH}）`)
  }
  try {
    assert.deepEqual(record, baseline)
  } catch (error) {
    await recordVisualDiff(scenario, info, error, 'metadata')
    throw new Error(
      `[UI-001] 可访问名称/焦点顺序基线不一致：工单 UI-001 / 页面 ${scenario.page}（${scenario.pageLabel}）/ 状态 ${scenario.state} / ${scenario.theme} / ${scenario.viewport.width}px / 场景 ${scenario.scenarioId}，基线 ${UI001_METADATA_PATH}`,
      { cause: error },
    )
  }
}
