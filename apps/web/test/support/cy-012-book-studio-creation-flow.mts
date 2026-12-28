import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { STUDIO_SCRIPT, syntheticSpeechWav } from '../../../api/test/support/book-studio-fixture.mts'
import {
  openStudio,
  uploadAudio,
  uploadPdf,
  verifyFilmPlaying,
  type StudioWebServices,
} from './cy-011-book-studio-flow.mts'
import { root } from './identity-fixtures.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/cy-012')

async function screenshot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

function freshAudioBytes(): Buffer {
  const bytes = Buffer.from(syntheticSpeechWav())
  bytes[bytes.length - 1] = (bytes[bytes.length - 1]! ^ 1) & 0xff
  return bytes
}

function exportCardForRun(page: Page, runId: string): Locator {
  return page.locator('[data-testid="book-studio-export"]').filter({
    has: page.locator(`[data-testid="book-studio-export-creation"][data-run-id="${runId}"]`),
  })
}

async function verifyFilmAttrs(card: Locator): Promise<void> {
  const revision = await card.getAttribute('data-revision')
  const option = await card.getAttribute('data-option')
  assert.ok(revision && option, '成片卡片应带修订号与版式')
  await verifyFilmPlaying(card, revision, option)
}

async function choosePickStyles(page: Page, styleIds: string[]): Promise<void> {
  await page.getByTestId('creation-mode-pick').click()
  const checked = page.locator('[data-testid^="creation-style-STY-"][data-selected="true"] input')
  while ((await checked.count()) > 0) {
    await checked.first().uncheck()
  }
  for (const styleId of styleIds) {
    await page.getByTestId(`creation-style-${styleId}`).locator('input').check()
  }
  await expect(page.getByTestId('creation-style-count')).toHaveText(`已选 ${styleIds.length}/30`)
}

async function verifyCatalogBoundaries(page: Page, legacyExportId: string): Promise<void> {
  await expect(page.getByTestId('book-studio-creation-panel')).toBeVisible()
  for (const mode of ['smart', 'random', 'pick', 'follow', 'free']) {
    await expect(page.getByTestId(`creation-mode-${mode}`)).toHaveCount(1)
  }
  await page.getByTestId('creation-mode-pick').click()
  await expect(page.locator('[data-testid^="creation-style-STY-"]')).toHaveCount(30)
  await page.getByTestId('creation-select-all-styles').click()
  await expect(page.getByTestId('creation-style-count')).toHaveText('已选 30/30')
  await page.getByTestId('creation-select-all-styles').click()
  await expect(page.getByTestId('creation-style-count')).toHaveText('已选 0/30')
  await page.getByTestId('creation-mode-follow').click()
  const unavailable = page.getByTestId('creation-unavailable-source')
  await expect(unavailable).toHaveCount(1, { timeout: 30_000 })
  await expect(unavailable).toHaveAttribute('data-export-id', legacyExportId)
  await expect(unavailable).toContainText('缺少可用分镜')
  await page.getByTestId('creation-mode-free').click()
  await expect(page.getByTestId('creation-free-model-info')).toContainText('synthetic-book-free')
  await expect(page.getByTestId('creation-free-billing')).toContainText('定价规则 v1')
  await expect(page.getByTestId('creation-free-billing')).toContainText('计费摘要')
}

async function prepareDraftOne(page: Page): Promise<{ draftId: string; legacyExportId: string }> {
  await uploadPdf(page)
  await page.getByTestId('book-studio-generate-ideas').click()
  const ideas = page.getByTestId('book-studio-idea')
  await expect.poll(() => ideas.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(3)
  await ideas.first().getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  const draftId = await draft.getAttribute('data-draft-id')
  assert.ok(draftId)
  await page.getByTestId('book-studio-script-input').fill(STUDIO_SCRIPT)
  await page.getByTestId('book-studio-category-select').selectOption('mixed')
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await expect(draft).toHaveAttribute('data-revision', '2')
  await page.getByTestId('book-studio-one-click').click()
  const legacyExport = page
    .locator('[data-testid="book-studio-export"]')
    .filter({ hasNot: page.locator('[data-testid="book-studio-export-creation"]') })
  await expect(legacyExport).toHaveCount(1, { timeout: 180_000 })
  const legacyExportId = await legacyExport.getAttribute('data-export-id')
  assert.ok(legacyExportId)
  return { draftId, legacyExportId }
}

async function runPickSingle(
  page: Page,
): Promise<{ sourceExportId: string; styleId: string; layout: string; sha: string }> {
  await choosePickStyles(page, ['STY-02', 'STY-04'])
  await page.getByTestId('creation-plan').click()
  const plan = page.getByTestId('creation-plan-result')
  await expect(plan).toBeVisible()
  await expect(plan).toHaveAttribute('data-mode', 'pick')
  const plannedStyle = await plan.getAttribute('data-style-id')
  assert.ok(plannedStyle === 'STY-02' || plannedStyle === 'STY-04')
  const seed = await plan.getAttribute('data-seed')
  assert.ok(seed && seed.length > 0)
  await expect(plan).toContainText('匹配原因')
  await expect(page.getByTestId('creation-plan-request')).toContainText('"STY-02"')
  await screenshot(page, '01-pick-plan-preview.png')
  await page.getByTestId('creation-submit').click()
  const run = page.locator('[data-testid="creation-run"][data-mode="pick"][data-kind="single"]')
  await expect(run).toHaveCount(1, { timeout: 180_000 })
  await expect(run).toHaveAttribute('data-status', 'completed')
  const runId = await run.getAttribute('data-run-id')
  assert.ok(runId)
  const card = exportCardForRun(page, runId)
  await expect(card).toHaveCount(1, { timeout: 60_000 })
  const meta = card.getByTestId('book-studio-export-creation')
  await expect(meta).toHaveAttribute('data-mode', 'pick')
  await expect(meta).toHaveAttribute('data-style-id', plannedStyle)
  await expect(meta).toHaveAttribute('data-seed', seed)
  const styleId = (await meta.getAttribute('data-style-id')) ?? ''
  const layout = (await meta.getAttribute('data-layout')) ?? ''
  const sha = (await card.getAttribute('data-sha256')) ?? ''
  const sourceExportId = (await card.getAttribute('data-export-id')) ?? ''
  assert.ok(styleId && layout && sha && sourceExportId)
  await expect(meta).toContainText('切镜节奏')
  await verifyFilmAttrs(card)
  await screenshot(page, '02-pick-export.png')
  return { sourceExportId, styleId, layout, sha }
}

async function runFreeSingle(page: Page): Promise<void> {
  await page.getByTestId('creation-mode-free').click()
  await expect(page.getByTestId('creation-free-model-info')).toContainText('synthetic-book-free')
  await expect(page.getByTestId('creation-free-billing')).toContainText('定价规则 v1')
  await expect(page.getByTestId('creation-free-billing')).toContainText('计费摘要')
  await page.getByTestId('creation-free-brief').fill('做一张讲晨间习惯的自由画面')
  await page.getByTestId('creation-free-model').selectOption('free-default')
  await expect(page.getByTestId('creation-free-brief-count')).toContainText('/500')
  await page.getByTestId('creation-free-summary').scrollIntoViewIfNeeded()
  await screenshot(page, '03-free-model-and-billing.png')
  const exportsBefore = await page.getByTestId('book-studio-export').count()
  assert.equal(exportsBefore, 2)
  await page.getByTestId('creation-submit').click()
  const pending = page.locator(
    '[data-testid="creation-run"][data-mode="free"][data-kind="single"][data-status="awaiting-confirmation"]',
  )
  await expect(pending).toHaveCount(1, { timeout: 30_000 })
  const runId = await pending.getAttribute('data-run-id')
  assert.ok(runId)
  const run = page.locator(`[data-testid="creation-run"][data-run-id="${runId}"]`)
  await expect(run.getByTestId('creation-pending-confirmation')).toBeVisible()
  await expect(run.getByTestId('creation-pending-model')).toContainText('synthetic-book-free')
  await expect(run.getByTestId('creation-pending-billing')).toContainText('定价规则 v1')
  await expect(page.getByTestId('book-studio-export')).toHaveCount(exportsBefore)
  await expect(page.locator('[data-testid="book-studio-export-creation"][data-mode="free"]')).toHaveCount(0)
  const confirm = run.getByTestId('creation-pending-confirm')
  const checkbox = run.getByTestId('creation-pending-confirm-checkbox')
  await expect(confirm).toBeDisabled()
  await expect(checkbox).not.toBeChecked()
  await checkbox.check()
  await expect(confirm).toBeEnabled()
  await confirm.click()
  await expect(run).toHaveAttribute('data-status', 'completed', { timeout: 180_000 })
  const card = exportCardForRun(page, runId)
  await expect(card).toHaveCount(1, { timeout: 60_000 })
  await expect(card.getByTestId('book-studio-export-creation')).toHaveAttribute('data-mode', 'free')
  const evidence = run.getByTestId('creation-run-evidence')
  await expect(evidence).toContainText('临时目录已清理 true')
  await expect(evidence).toContainText('可发布文件 0')
  await expect(evidence).toContainText('AST')
  await expect(card.getByTestId('book-studio-export-evidence')).toContainText('临时目录已清理 true')
  await verifyFilmAttrs(card)
  await run.scrollIntoViewIfNeeded()
  await screenshot(page, '04-free-confirmed-sandbox-evidence.png')
}

async function runFreeEvil(page: Page): Promise<void> {
  await page.getByTestId('creation-mode-free').click()
  await page.getByTestId('creation-free-brief').fill('尝试读取宿主文件与任意模块')
  await page.getByTestId('creation-free-model').selectOption('free-evil')
  await expect(page.getByTestId('creation-free-billing')).toContainText('synthetic-book-free-evil')
  const exportsBefore = await page.getByTestId('book-studio-export').count()
  await page.getByTestId('creation-submit').click()
  const pending = page.locator(
    '[data-testid="creation-run"][data-mode="free"][data-kind="single"][data-status="awaiting-confirmation"]',
  )
  await expect(pending).toHaveCount(1, { timeout: 30_000 })
  const runId = await pending.getAttribute('data-run-id')
  assert.ok(runId)
  const run = page.locator(`[data-testid="creation-run"][data-run-id="${runId}"]`)
  await run.getByTestId('creation-pending-confirm-checkbox').check()
  await run.getByTestId('creation-pending-confirm').click()
  await expect(run).toHaveAttribute('data-status', 'failed', { timeout: 60_000 })
  await expect(page.getByTestId('creation-error')).toContainText('TSX 片段未通过白名单校验')
  await expect(run.getByTestId('creation-run-failure')).toContainText('BOOK_CREATION_AST_REJECTED')
  await expect(page.getByTestId('book-studio-export')).toHaveCount(exportsBefore)
  await expect(page.locator('[data-testid="book-studio-export-creation"][data-mode="free"]')).toHaveCount(1)
  await run.scrollIntoViewIfNeeded()
  await screenshot(page, '05-free-evil-blocked.png')
}

async function prepareDraftTwo(page: Page, draft1Id: string): Promise<string> {
  const ideas = page.getByTestId('book-studio-idea')
  await expect(ideas).toHaveCount(3)
  await ideas.nth(1).getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toHaveAttribute('data-revision', '0')
  const draftId = await draft.getAttribute('data-draft-id')
  assert.ok(draftId)
  assert.notEqual(draftId, draft1Id)
  await page.getByTestId('book-studio-script-input').fill(STUDIO_SCRIPT)
  await page.getByTestId('book-studio-category-select').selectOption('mixed')
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await uploadAudio(page, freshAudioBytes())
  await expect(draft).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
  return draftId
}

async function addBatchEntry(page: Page, expectedCount: number, mode: string): Promise<void> {
  await page.getByTestId('creation-batch-add').click()
  await expect(page.getByTestId('creation-batch-item')).toHaveCount(expectedCount)
  await expect(page.getByTestId('creation-batch-item').last()).toHaveAttribute('data-mode', mode)
}

async function buildBatchQueue(
  page: Page,
  draft1Id: string,
  draft2Id: string,
  sourceExportId: string,
): Promise<void> {
  await page.getByTestId('creation-draft-select').selectOption(draft1Id)
  await page.getByTestId('creation-mode-smart').click()
  await addBatchEntry(page, 1, 'smart')
  await page.getByTestId('creation-mode-random').click()
  await addBatchEntry(page, 2, 'random')
  await choosePickStyles(page, ['STY-07', 'STY-10'])
  await addBatchEntry(page, 3, 'pick')
  await addBatchEntry(page, 4, 'pick')
  await page.getByTestId('creation-draft-select').selectOption(draft2Id)
  await page.getByTestId('creation-mode-follow').click()
  await page.getByTestId('creation-follow-source').selectOption(sourceExportId)
  await addBatchEntry(page, 5, 'follow')
  await page.getByTestId('creation-mode-free').click()
  await page.getByTestId('creation-free-brief').fill('批量自由创作确认模型与计费')
  await page.getByTestId('creation-free-model').selectOption('free-variant')
  await addBatchEntry(page, 6, 'free')
  await expect(page.getByTestId('creation-batch-count')).toHaveText('队列 6/30')
}

type BatchContext = {
  batchId: string
  runIds: Record<number, string>
}

async function inspectBatchRuns(page: Page): Promise<BatchContext> {
  const cards = page.locator('[data-testid="creation-run"][data-kind="batch"]')
  await expect(cards).toHaveCount(6, { timeout: 300_000 })
  await expect(page.getByTestId('creation-batch-count')).toHaveText('队列 0/30')
  const runIds: Record<number, string> = {}
  let batchId = ''
  for (let index = 1; index <= 6; index += 1) {
    const card = page.locator(`[data-testid="creation-run"][data-kind="batch"][data-batch-index="${index}"]`)
    await expect(card).toHaveCount(1)
    const runId = await card.getAttribute('data-run-id')
    assert.ok(runId)
    runIds[index] = runId
    const matched = (await card.getAttribute('data-batch-id')) ?? ''
    assert.ok(matched.length > 0, `第 ${index} 条应展示批次号`)
    if (batchId.length === 0) batchId = matched
    assert.equal(matched, batchId)
  }
  const pickFirst = page.locator(`[data-testid="creation-run"][data-run-id="${runIds[3]}"]`)
  const pickSecond = page.locator(`[data-testid="creation-run"][data-run-id="${runIds[4]}"]`)
  const follow = page.locator(`[data-testid="creation-run"][data-run-id="${runIds[5]}"]`)
  const free = page.locator(`[data-testid="creation-run"][data-run-id="${runIds[6]}"]`)
  await expect(pickFirst).toContainText('STY-07')
  await expect(pickFirst).toContainText('第 1/2 款')
  await expect(pickSecond).toContainText('STY-10')
  await expect(pickSecond).toContainText('第 2/2 款')
  await expect(follow).toHaveAttribute('data-status', 'completed')
  await expect(follow).toContainText('延续源')
  await expect(free).toHaveAttribute('data-status', 'awaiting-confirmation')
  await expect(free.getByTestId('creation-pending-confirmation')).toBeVisible()
  await page.getByTestId('creation-runs').scrollIntoViewIfNeeded()
  await screenshot(page, '06-batch-six-runs.png')
  return { batchId, runIds }
}

async function verifyBatchDraftOneExports(page: Page, batch: BatchContext, draft1Id: string): Promise<void> {
  await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${draft1Id}"]`).click()
  const expectations = [
    { index: 1, mode: 'smart', style: null },
    { index: 2, mode: 'random', style: null },
    { index: 3, mode: 'pick', style: 'STY-07' },
    { index: 4, mode: 'pick', style: 'STY-10' },
  ]
  for (const item of expectations) {
    const card = exportCardForRun(page, batch.runIds[item.index]!)
    await expect(card).toHaveCount(1, { timeout: 60_000 })
    const meta = card.getByTestId('book-studio-export-creation')
    await expect(meta).toHaveAttribute('data-mode', item.mode)
    if (item.style !== null) await expect(meta).toHaveAttribute('data-style-id', item.style)
    await expect(card.getByTestId('book-studio-export-batch')).toContainText(`第 ${item.index} 条`)
    await expect(card.getByTestId('book-studio-export-batch')).toContainText(batch.batchId)
  }
  const pickCard = exportCardForRun(page, batch.runIds[3]!)
  await verifyFilmAttrs(pickCard)
}

async function verifyFollowAndConfirmBatchFree(
  page: Page,
  batch: BatchContext,
  source: { sourceExportId: string; styleId: string; layout: string; sha: string },
  draft2Id: string,
): Promise<void> {
  await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${draft2Id}"]`).click()
  const followCard = exportCardForRun(page, batch.runIds[5]!)
  await expect(followCard).toHaveCount(1, { timeout: 60_000 })
  const followMeta = followCard.getByTestId('book-studio-export-creation')
  await expect(followMeta).toHaveAttribute('data-mode', 'follow')
  await expect(followMeta).toHaveAttribute('data-style-id', source.styleId)
  await expect(followMeta).toHaveAttribute('data-layout', source.layout)
  await expect(followCard.getByTestId('book-studio-export-source')).toContainText(source.sourceExportId)
  const followSha = await followCard.getAttribute('data-sha256')
  assert.ok(followSha && followSha !== source.sha)
  await verifyFilmAttrs(followCard)
  await screenshot(page, '07-batch-follow-export.png')

  const freeRunId = batch.runIds[6]!
  const freeRun = page.locator(`[data-testid="creation-run"][data-run-id="${freeRunId}"]`)
  await expect(exportCardForRun(page, freeRunId)).toHaveCount(0)
  await expect(freeRun.getByTestId('creation-pending-model')).toContainText('synthetic-book-free-alt')
  await expect(freeRun.getByTestId('creation-pending-billing')).toContainText(
    '未配置 synthetic-book-free-alt',
  )
  await expect(freeRun.getByTestId('creation-pending-billing')).toContainText('使用通用定价规则 v1')
  await expect(freeRun.getByTestId('creation-pending-billing')).toContainText('预估 6000')
  await expect(freeRun.getByTestId('creation-pending-billing')).toContainText(
    '算力（毫秒）：按预估 6000 预留，按实际用量结算',
  )
  await expect(freeRun.getByTestId('creation-pending-billing').locator('strong')).toContainText('0.002400')
  await expect(freeRun.getByTestId('creation-pending-billing')).toContainText(
    '供应商费用（人民币元）：按预估 0.002400 元 预留，按实际用量结算',
  )
  await expect(freeRun.getByTestId('creation-pending-billing')).toContainText(
    '供应商费用（微元）：按预估 2400 预留，按实际用量结算',
  )
  const confirm = freeRun.getByTestId('creation-pending-confirm')
  await expect(confirm).toBeDisabled()
  await freeRun.getByTestId('creation-pending-confirm-checkbox').check()
  await expect(confirm).toBeEnabled()
  await confirm.click()
  await expect(freeRun).toHaveAttribute('data-status', 'completed', { timeout: 180_000 })
  const card = exportCardForRun(page, freeRunId)
  await expect(card).toHaveCount(1, { timeout: 60_000 })
  const meta = card.getByTestId('book-studio-export-creation')
  await expect(meta).toHaveAttribute('data-mode', 'free')
  await expect(card.getByTestId('book-studio-export-batch')).toContainText('第 6 条')
  await expect(card.getByTestId('book-studio-export-batch')).toContainText(batch.batchId)
  await expect(freeRun.getByTestId('creation-run-evidence')).toContainText('临时目录已清理 true')
  await expect(freeRun.getByTestId('creation-run-evidence')).toContainText('可发布文件 0')
  await expect(card.getByTestId('book-studio-export-evidence')).toContainText('临时目录已清理 true')
  await verifyFilmAttrs(card)
  await card.scrollIntoViewIfNeeded()
  await screenshot(page, '08-batch-free-confirmed.png')
}

export async function runCreationFlow(
  page: Page,
  services: StudioWebServices,
  blocked: string[],
  cost: { profileKey: string },
): Promise<void> {
  await openStudio(page, services)
  const { draftId: draft1Id, legacyExportId } = await prepareDraftOne(page)
  await verifyCatalogBoundaries(page, legacyExportId)
  const source = await runPickSingle(page)
  await runFreeSingle(page)
  cost.profileKey = 'free-evil'
  await runFreeEvil(page)
  cost.profileKey = 'free-variant'
  const draft2Id = await prepareDraftTwo(page, draft1Id)
  await buildBatchQueue(page, draft1Id, draft2Id, source.sourceExportId)
  await screenshot(page, '05b-batch-queue.png')
  await page.getByTestId('creation-batch-submit').click()
  const batch = await inspectBatchRuns(page)
  await verifyBatchDraftOneExports(page, batch, draft1Id)
  await verifyFollowAndConfirmBatchFree(page, batch, source, draft2Id)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('creation-error')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
}
