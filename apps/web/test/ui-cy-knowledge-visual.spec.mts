import assert from 'node:assert/strict'
import { expect, test, type Page } from '@playwright/test'
import { openStudio, type StudioWebServices } from './support/cy-011-book-studio-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { freeModelCost } from './support/studio-free-seed.mts'
import {
  BASELINE_CAPTURE,
  CAPTURE_ONLY,
  RENAMES,
  requestSummary,
  startRealSampleProject,
  type VisualScenarioMeta,
} from './ui-cy-knowledge-visual-support.spec.mts'
import {
  assertNarrowOwnerFlow,
  auditReadonlyAndRevocation,
  buildQueueAndCost,
  createFailedFreeRun,
  createFilmDraft,
  importFiveBooks,
  submitBatchOnce,
} from './ui-cy-knowledge-visual-book-flow.spec.mts'
import {
  auditLayoutPreviewLightbox,
  auditOriginalPageViewer,
  installSourcePageFixture,
} from './ui-cy-knowledge-visual-source.spec.mts'
import { captureOwnerScenarios, writeManifest } from './ui-cy-knowledge-visual-capture.spec.mts'

async function prepareOwnerWorkspace(page: Page, services: StudioWebServices) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openStudio(page, services)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByTestId('book-studio-empty')).toBeVisible()
  await expect(page.getByTestId('book-studio-empty')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('book-studio-pdf-input')).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1440, height: 900 })
  const data = await importFiveBooks(page, services)
  assert.equal(data.files.length, 5)
  assert.equal(data.pages, data.source === 'optisensus-archive' ? 27 : 30)
  const longTitle = RENAMES.find((entry) => entry.index === 3)!.title
  const drafts = await createFilmDraft(page, data.longBookId, longTitle)
  const sourcePageFixture = BASELINE_CAPTURE ? null : await installSourcePageFixture(page, data.longBookId)
  const sourcePageAudit = sourcePageFixture
    ? await auditOriginalPageViewer({
        page,
        fixture: sourcePageFixture,
        data,
        firstDraftId: drafts.firstDraftId,
        secondDraftId: drafts.secondDraftId,
        longTitle,
      })
    : null
  const layoutPreviewAudit = BASELINE_CAPTURE ? null : await auditLayoutPreviewLightbox(page)
  const financeWrites = await buildQueueAndCost(page)
  const confirmPostsWhileDisabled = await createFailedFreeRun(page)
  const exportsBeforeBatch = await page.getByTestId('book-studio-export').count()
  assert.equal(exportsBeforeBatch, 1)
  const failedRuns = await page.locator('[data-testid="creation-run"][data-status="failed"]').count()
  assert.ok(failedRuns >= 1)
  return {
    data,
    drafts,
    sourcePageFixture,
    sourcePageAudit,
    layoutPreviewAudit,
    financeWrites,
    confirmPostsWhileDisabled,
    exportsBeforeBatch,
    failedRuns,
    longTitle,
  }
}

function assertNoSideEffects(input: {
  blocked: string[]
  owner: Awaited<ReturnType<typeof prepareOwnerWorkspace>>
}): void {
  assert.deepEqual(input.blocked, [])
  assert.equal(input.owner.confirmPostsWhileDisabled, 0)
  assert.equal(input.owner.financeWrites, 0)
  if (input.owner.sourcePageFixture) {
    assert.deepEqual(
      input.owner.sourcePageFixture.requests.filter((entry) => entry.method !== 'GET'),
      [],
      '按需原页查看只能产生 GET 请求，不得触发写入或派单',
    )
  }
}

test('CY 知识视频主工作台视觉样板：真实五书、长稿、队列、费用、成片、失败与只读撤权', async ({ page }) => {
  test.setTimeout(1_200_000)
  const services = await startRealSampleProject(freeModelCost())
  const blocked: string[] = []
  const captured: VisualScenarioMeta[] = []
  const requests = requestSummary(page)
  try {
    const webOrigin = new URL(services.webBase).origin
    await blockExternal(page, webOrigin, blocked, services.allowedOrigins)
    const owner = await prepareOwnerWorkspace(page, services)
    await captureOwnerScenarios(page, owner, captured)
    if (!CAPTURE_ONLY) await assertNarrowOwnerFlow(page, owner.longTitle)
    const batchPostsOnDoubleClick = await submitBatchOnce(page)
    const readonlyAudit = await auditReadonlyAndRevocation({
      page,
      services,
      data: owner.data,
      longTitle: owner.longTitle,
      firstDraftId: owner.drafts.firstDraftId,
      sourcePageFixture: owner.sourcePageFixture,
      captured,
    })
    assertNoSideEffects({ blocked, owner })
    await writeManifest({
      owner,
      blocked,
      captured,
      requests,
      batchPostsOnDoubleClick,
      readonlyAudit,
    })
  } finally {
    await services.close()
  }
})
