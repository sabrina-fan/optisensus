import { expect, test, type Page } from '@playwright/test'
import {
  repeatedReviewTimeline,
  tenSecondDurationPts,
} from '../../api/test/support/jm-004-transcription-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { configureNarrationSpeechBudget } from './support/jm-001-narration-web-fixtures.mts'
import { loginNarration } from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'
import {
  createJm004Task,
  openNarrationPage,
  uploadJm004Benchmark,
} from './support/jm-004-transcription-web-flow.mts'
import {
  assertSegmentListenWindows,
  installJm004MediaProbe,
} from './support/jm-004-transcription-web-media.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

async function checkReview(page: Page) {
  await expect(page.getByTestId('transcription-review-heading')).toHaveText('回听校对 · 2句建议重点检查')
  await expect(page.getByTestId('transcription-segment-uncertain-0')).toHaveText(
    '重点回听词语：公园、我们、公园',
  )
  await expect(page.getByTestId('transcription-segment-reasons-0')).toHaveText('复核原因：部分词语把握较低')
  await expect(page.getByTestId('transcription-segment-uncertain-1')).toHaveCount(0)
  await expect(page.getByTestId('transcription-segment-raw-0')).toContainText('公園今天開放，我們去公園吧。')
}

test('JM-004 同句低把握词逐次展示，重开任务保留原顺序与回听边界', async ({ page }) => {
  const services = await startNarrationWebServices()
  try {
    const blocked: string[] = []
    await installJm004MediaProbe(page)
    await blockExternal(page, services.webBase, blocked, [services.assetsBase])
    await loginNarration(page, services)
    await openNarrationPage(page, services, true)
    const id = await createJm004Task(page)
    await uploadJm004Benchmark(page, services)
    await configureNarrationSpeechBudget(services, 'speech.transcribe')
    services.simulator.setSpeechScenario({
      submitStatus: 'normalizing',
      steps: ['normalizing', 'succeeded', 'succeeded'],
      timeline: repeatedReviewTimeline(),
      durationPts: tenSecondDurationPts,
    })
    await clickAndAwait(page, page.getByTestId('transcription-start-button'), 'POST', '/transcribe', 202)
    await expect(page.getByTestId('transcription-status')).toHaveText('识别完成', { timeout: 20000 })
    await checkReview(page)
    await openNarrationPage(page, services, true)
    const read = page.waitForResponse(
      (r) =>
        r.request().method() === 'GET' &&
        new URL(r.url()).pathname.endsWith('/jm/tasks/' + id + '/transcription'),
    )
    await page.locator('[data-testid="narration-task-item"][data-task-id="' + id + '"]').click()
    const response = await read
    expect(response.status()).toBe(200)
    expect(await response.json()).toMatchObject({
      transcription: {
        reviewCount: 2,
        segments: [
          { beginMs: 0, endMs: 4280, uncertainWords: ['公园', '我们', '公园'] },
          { beginMs: 5760, endMs: 9720, uncertainWords: [] },
        ],
      },
    })
    await checkReview(page)
    await page
      .getByTestId('transcription-segments')
      .screenshot({ path: test.info().outputPath('review.png') })
    await assertSegmentListenWindows(page)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
