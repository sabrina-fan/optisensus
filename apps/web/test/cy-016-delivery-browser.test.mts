import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  deliveryScreenshot,
  startDeliveryWebServices,
  type DeliverySourceSeed,
  type DeliveryWebServices,
} from './support/editor-delivery-web-services.mts'
import {
  initializeSourceEditor,
  loginDelivery,
  openTargetFromHistory,
  openTargetViaReusedLink,
  submitNewHandoff,
  submitRepeatedHandoff,
  verifyProjectListed,
  type HandoffSeed,
} from './support/editor-delivery-web-handoff.mts'
import {
  createExportAndWait,
  editTargetRevisionOne,
  reloadAndEditSecondRevision,
  verifyExportedRevision,
  verifyHistoricalExportUnchanged,
  type DeliveryPathContext,
  type FirstSubtitles,
} from './support/editor-delivery-web-export.mts'
import {
  triggerMissingExportError,
  verifyMissingExportArchive,
  verifyMissingSourceHandoff,
} from './support/editor-delivery-web-missing.mts'

type PathInput = {
  label: string
  slug: string
  source: DeliverySourceSeed
  seed: HandoffSeed
  sourceSubtitle: string
  firstSubtitles: FirstSubtitles
  secondSubtitle: string
}

type ExportEvidence = { firstExportId: string; firstZip: Buffer }

async function handoffToTarget(
  page: Page,
  services: DeliveryWebServices,
  input: PathInput,
): Promise<DeliveryPathContext> {
  await initializeSourceEditor(page, services, input.source, input.sourceSubtitle)
  const targetProjectId = await submitNewHandoff(page, input.source, input.seed)
  await deliveryScreenshot(page, `${input.slug}-01-handoff-created.png`)
  await verifyProjectListed(page, services, targetProjectId, input.seed.projectName)
  await deliveryScreenshot(page, `${input.slug}-02-project-list.png`)
  const replacement = await services.uploadReplacement(targetProjectId)
  const ctx: DeliveryPathContext = {
    label: input.label,
    slug: input.slug,
    sourceProjectId: input.source.projectId,
    targetProjectId,
    targetProjectName: input.seed.projectName,
    replacement,
    seed: input.seed,
  }
  await openTargetFromHistory(page, services, input.source, targetProjectId, input.seed.projectName)
  return ctx
}

async function runExportRounds(
  page: Page,
  services: DeliveryWebServices,
  ctx: DeliveryPathContext,
  input: PathInput,
): Promise<ExportEvidence> {
  await editTargetRevisionOne(page, ctx, input.firstSubtitles)
  await deliveryScreenshot(page, `${ctx.slug}-03-target-revision1.png`)
  const firstExportId = await createExportAndWait(page, 1, 1)
  await deliveryScreenshot(page, `${ctx.slug}-04-export-ready.png`)
  const firstDownloads = await verifyExportedRevision(page, services, ctx, {
    exportId: firstExportId,
    revision: 1,
    subtitles: [input.firstSubtitles.first, input.firstSubtitles.second],
  })
  await reloadAndEditSecondRevision(page, {
    firstSubtitle: input.firstSubtitles.first,
    secondSubtitle: input.secondSubtitle,
  })
  await deliveryScreenshot(page, `${ctx.slug}-05-reloaded-revision2.png`)
  const secondExportId = await createExportAndWait(page, 2, 2)
  await deliveryScreenshot(page, `${ctx.slug}-06-re-export-history.png`)
  await verifyExportedRevision(page, services, ctx, {
    exportId: secondExportId,
    revision: 2,
    subtitles: [input.secondSubtitle, input.firstSubtitles.second],
  })
  await verifyHistoricalExportUnchanged(page, services, ctx, {
    exportId: firstExportId,
    revision: 1,
    expected: firstDownloads,
  })
  return { firstExportId, firstZip: firstDownloads.zip }
}

async function repeatAndCheckMissing(
  page: Page,
  services: DeliveryWebServices,
  input: PathInput,
  ctx: DeliveryPathContext,
  evidence: ExportEvidence,
): Promise<void> {
  await submitRepeatedHandoff(page, services, input.source, input.seed, ctx.targetProjectId)
  await deliveryScreenshot(page, `${ctx.slug}-07-handoff-reused.png`)
  await openTargetViaReusedLink(page, ctx.targetProjectId, 2, '3 个修订')
  await deliveryScreenshot(page, `${ctx.slug}-08-reused-target-preserved.png`)
  await triggerMissingExportError(page, services, ctx, {
    expectedDraftSubtitle: input.secondSubtitle,
  })
  await deliveryScreenshot(page, `${ctx.slug}-09-missing-asset-export.png`)
  await verifyMissingExportArchive(page, services, ctx, {
    firstExportId: evidence.firstExportId,
    firstZip: evidence.firstZip,
  })
}

async function runDeliveryPath(page: Page, services: DeliveryWebServices, input: PathInput): Promise<void> {
  const ctx = await handoffToTarget(page, services, input)
  const evidence = await runExportRounds(page, services, ctx, input)
  await repeatAndCheckMissing(page, services, input, ctx, evidence)
}

async function verifyMissingSourceFlow(page: Page, services: DeliveryWebServices): Promise<void> {
  const seed: HandoffSeed = {
    kind: 'auto-edit',
    sourceId: 'missing-source-task',
    sourceTitle: '缺失源素材任务',
    projectName: '不应创建的交接工程',
    initialSubtitle: '缺素材初稿字幕',
  }
  await initializeSourceEditor(page, services, services.missingSource, '缺素材来源字幕')
  await verifyMissingSourceHandoff(page, services, services.missingSource, seed)
  await deliveryScreenshot(page, 'missing-source-01-handoff-error.png')
}

function autoInput(services: DeliveryWebServices): PathInput {
  return {
    label: '自动剪辑',
    slug: 'auto',
    source: services.autoSource,
    seed: {
      kind: 'auto-edit',
      sourceId: 'auto-task-cy016',
      sourceTitle: '自动剪辑任务 A',
      projectName: '交接工程-自动剪辑',
      initialSubtitle: '自动剪辑初稿字幕',
    },
    sourceSubtitle: '自动剪辑来源字幕',
    firstSubtitles: { first: '自动剪辑修订一：首秒替换字幕', second: '自动剪辑修订一：后段保留原音轨' },
    secondSubtitle: '自动剪辑修订二：重载后再次编辑',
  }
}

function bookInput(services: DeliveryWebServices): PathInput {
  return {
    label: '图书草稿',
    slug: 'book',
    source: services.bookSource,
    seed: {
      kind: 'book-draft',
      sourceId: 'book-draft-cy016',
      sourceTitle: '图书草稿任务 B',
      projectName: '交接工程-图书草稿',
      initialSubtitle: '图书草稿初稿字幕',
      bookId: services.book.id,
    },
    sourceSubtitle: '图书草稿来源字幕',
    firstSubtitles: { first: '图书草稿修订一：首秒替换字幕', second: '图书草稿修订一：后段保留原音轨' },
    secondSubtitle: '图书草稿修订二：重载后再次编辑',
  }
}

async function assertGlobalUiClean(page: Page, blocked: readonly string[]): Promise<void> {
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-load-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-asset-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-export-error')).toHaveCount(0)
}

test('CY-016 成片、字幕与工程交接：自动剪辑与图书草稿完整浏览器链路', { timeout: 420000 }, async () => {
  const services = await startDeliveryWebServices()
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
    const page = await context.newPage()
    const blocked: string[] = []
    const localOrigins = [new URL(services.platform.url).origin, new URL(services.simulator.url).origin]
    await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
    try {
      await loginDelivery(page, services)
      await runDeliveryPath(page, services, autoInput(services))
      await runDeliveryPath(page, services, bookInput(services))
      await verifyMissingSourceFlow(page, services)
      await assertGlobalUiClean(page, blocked)
    } finally {
      await context.close()
    }
  } finally {
    await browser?.close().catch(() => undefined)
    await services.close()
  }
})
