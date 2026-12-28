import { expect, test } from '@playwright/test'
import { configureSegmentReviewBudgets } from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration, recordNarrationTraffic } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { openNarrationPage } from './support/jm-004-transcription-web-flow.mts'
import { assertNoSecretLeak } from './support/jm-004-transcription-web-viewer.mts'
import {
  LINE,
  resetSegmentReviewScenario,
  setSegmentReviewScenario,
} from './support/jm-013-segment-review-web-flow.mts'
import { syntheticClip } from '../../api/test/support/jm-014-composition-media.mts'
import {
  JM014_SCREENSHOT_DIR,
  composeViaApi,
  createCompositionTask,
  jm014PanelScreenshot,
  jm014Screenshot,
  openCompositionTask,
  readTaskVersion,
  reviewClipViaApi,
  uploadClipViaApi,
  writeJm014Artifact,
} from './support/jm-014-composition-web-flow.mts'
import {
  assertApiMatchesComposition,
  assertAssetAndArchive,
  assertInitialPanel,
  assertPolicyTexts,
  assertPreviewAndBrowserDownload,
  cardOf,
  type FlowContext,
} from './support/jm-014-composition-web-asserts.mts'
import {
  composeFirstComposition,
  composeSecondComposition,
  replaceSecondSegmentAndCheckHistory,
  reviewAndCheckConflict,
  reviewBothSegments,
  verifySecondOutputs,
} from './support/jm-014-composition-web-steps.mts'

let services: NarrationWebServices
let clips: { red4: Buffer; blue4: Buffer; green6: Buffer }

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices({
    partSizeBytes: 1_048_576,
    screenshotDir: JM014_SCREENSHOT_DIR,
    label: 'JM-014 成片合成 Web',
    batch: 'jm014web',
  })
  await configureSegmentReviewBudgets(services)
  clips = {
    red4: syntheticClip({ color: 'red', seconds: 4 }),
    blue4: syntheticClip({ color: 'blue', seconds: 4 }),
    green6: syntheticClip({ color: 'green', seconds: 6 }),
  }
})

test.afterAll(async () => {
  await services?.close()
})

test('JM-014 按段落顺序合成 8 秒成片、换片标记历史版本、冲突保留旧版并重合成 10 秒可预览下载归档', async ({
  page,
}) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  const taskId = await createCompositionTask(services, {
    name: 'JM-014 成片合成主流程',
    segments: [LINE, LINE],
  })
  await uploadClipViaApi(services, taskId, 0, clips.red4, '首段红4秒.mp4')
  await uploadClipViaApi(services, taskId, 1, clips.blue4, '第二段蓝4秒.mp4')
  await openNarrationPage(page, services, true)
  await openCompositionTask(page, services, taskId)
  const ctx: FlowContext = { page, taskId, services, traffic, blocked, clips }
  try {
    await assertInitialPanel(ctx)
    await reviewBothSegments(ctx)
    const v1 = await composeFirstComposition(ctx)
    await assertApiMatchesComposition(ctx, v1, [1, 1])
    await assertAssetAndArchive(ctx, v1)
    const v1Bytes = await assertPreviewAndBrowserDownload(ctx, v1, {
      durationSeconds: 8,
      colors: [
        { atSeconds: 2, color: 'red' },
        { atSeconds: 6, color: 'blue' },
      ],
    })
    await writeJm014Artifact('final-composition-v1-8s.mp4', v1Bytes)
    await jm014Screenshot(page, '01-first-8s-composition.png')
    await jm014PanelScreenshot(page, '01-panel-first-8s-composition.png')
    await replaceSecondSegmentAndCheckHistory(ctx)
    await jm014Screenshot(page, '02-history-during-review.png')
    await jm014PanelScreenshot(page, '02-panel-history-during-review.png')
    await reviewAndCheckConflict(ctx, v1)
    const v2 = await composeSecondComposition(ctx, v1)
    await verifySecondOutputs(ctx, v1, v2)
  } finally {
    resetSegmentReviewScenario(services)
  }
})

test('JM-014 只读成员可查看成片并预览下载，但不能确认许可或发起合成', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const taskId = await createCompositionTask(services, {
    name: 'JM-014 成片合成只读成员',
    segments: [LINE, LINE],
  })
  await uploadClipViaApi(services, taskId, 0, clips.red4, '只读首段红4秒.mp4')
  await uploadClipViaApi(services, taskId, 1, clips.blue4, '只读第二段蓝4秒.mp4')
  setSegmentReviewScenario(services, LINE)
  await reviewClipViaApi(services, taskId, 0)
  await reviewClipViaApi(services, taskId, 1)
  const version = await readTaskVersion(services, taskId)
  const { composition } = await composeViaApi(services, taskId, version)
  await loginNarration(page, services, services.viewerEmail)
  await openNarrationPage(page, services, false)
  await openCompositionTask(page, services, taskId)
  const ctx: FlowContext = { page, taskId, services, traffic, blocked, clips }
  try {
    const panel = page.getByTestId('final-composition-panel')
    await expect(panel).toHaveAttribute('data-can-write', 'false')
    await expect(page.getByTestId('final-composition-readonly')).toContainText('只读成员')
    await assertPolicyTexts(page)
    await expect(page.getByTestId('final-composition-gate')).toHaveAttribute('data-ready', 'true')
    const card = cardOf(page, composition.compositionId)
    await expect(card).toHaveAttribute('data-status', 'current')
    await expect(card.getByTestId('final-composition-output')).toContainText('8.0 秒')
    await expect(page.getByTestId('final-license-confirm')).toBeDisabled()
    await expect(page.getByTestId('final-license-confirm')).not.toBeChecked()
    await expect(page.getByTestId('final-compose-button')).toBeDisabled()
    await expect(page.getByTestId(`final-preview-button-${composition.compositionId}`)).toBeEnabled()
    await expect(page.getByTestId(`final-download-button-${composition.compositionId}`)).toBeEnabled()
    await assertPreviewAndBrowserDownload(ctx, composition, {
      durationSeconds: 8,
      colors: [
        { atSeconds: 2, color: 'red' },
        { atSeconds: 6, color: 'blue' },
      ],
    })
    const writes = traffic.requests.filter(
      (request) =>
        request.url.includes('/api/workbench/') &&
        request.method !== 'GET' &&
        !new URL(request.url).pathname.endsWith('/read-grants'),
    )
    expect(writes).toEqual([])
    const grants = traffic.requests.filter((request) =>
      new URL(request.url).pathname.endsWith('/read-grants'),
    )
    expect(grants).toHaveLength(2)
    await jm014Screenshot(page, '05-viewer-readonly.png')
    await jm014PanelScreenshot(page, '05-panel-viewer-readonly.png')
    await traffic.flush()
    await assertNoSecretLeak(page, traffic, services)
    expect(blocked).toEqual([])
  } finally {
    resetSegmentReviewScenario(services)
  }
})

for (const kind of ['narration', 'tour'] as const)
  test(
    'JM-WATERMARK ' + kind + ' 素材使用确认可原样合成，重开预览下载不声明官方权益',
    async ({ page }, info) => {
      const { markedClip, assertMark } = await import('../../api/test/support/jm-watermark-clip.mts')
      const { clickCompose, readFinalState } = await import('./support/jm-014-composition-web-flow.mts')
      const blocked: string[] = []
      await blockExternal(page, services.webBase, blocked, [services.assetsBase])
      const traffic = recordNarrationTraffic(page)
      await loginNarration(page, services)
      const taskId = await createCompositionTask(services, {
        kind,
        name: '保留渠道标识' + kind,
        segments: [LINE],
      })
      await uploadClipViaApi(services, taskId, 0, kind === 'tour' ? markedClip() : clips.red4, '样片.mp4')
      setSegmentReviewScenario(services, LINE)
      try {
        await reviewClipViaApi(services, taskId, 0)
        await openNarrationPage(page, services, true)
        await openCompositionTask(page, services, taskId)
        const original = page.getByTestId('final-preserve-confirm')
        const official = page.getByTestId('final-license-confirm')
        await expect(official).not.toBeChecked()
        await expect(page.getByTestId('final-compose-button')).toBeDisabled()
        await page.getByTestId('final-compose-box').screenshot({ path: info.outputPath('options.png') })
        await expect(original).toBeEnabled()
        await expect(original).not.toBeChecked()
        await original.check()
        await expect(official).not.toBeChecked()
        const response = await clickCompose(page, taskId)
        expect(response.status()).toBe(201)
        expect(response.request().postDataJSON()).toMatchObject({
          licenseAuthorized: false,
          materialAuthorized: true,
          watermarkMode: 'preserve',
          watermarkErase: false,
        })
        const composition = (await readFinalState(services, taskId)).compositions[0]!
        expect(composition.license.officialWatermarkFree).toBe(false)
        await openNarrationPage(page, services, true)
        await openCompositionTask(page, services, taskId)
        await expect(original).not.toBeChecked()
        await expect(official).not.toBeChecked()
        await expect(page.getByTestId('final-license-info')).toContainText('保留原片标识')
        await page.getByTestId('final-composition-panel').screenshot({ path: info.outputPath('result.png') })
        const downloaded = await assertPreviewAndBrowserDownload(
          { page, taskId, services, traffic, blocked, clips },
          composition,
          { durationSeconds: 4, colors: [{ atSeconds: 2, color: 'red' }] },
        )
        if (kind === 'tour') assertMark(downloaded)
        expect(blocked).toEqual([])
      } finally {
        resetSegmentReviewScenario(services)
      }
    },
  )
