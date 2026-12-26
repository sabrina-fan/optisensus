import { expect, test } from '@playwright/test'
import { configureNarrationSpeechBudget } from './support/jm-001-narration-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginNarration, recordNarrationTraffic } from './support/jm-001-narration-web-flow.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import {
  createJm004Task,
  jm004Screenshot,
  openNarrationPage,
  setTenSecondScenario,
  uploadJm004Benchmark,
} from './support/jm-004-transcription-web-flow.mts'
import { installJm004MediaProbe } from './support/jm-004-transcription-web-media.mts'
import { assertHotwordBoundaries } from './support/jm-004-transcription-web-progress.mts'
import { previewPunctuationOnly, reloadAndReopenTask } from './support/jm-004-transcription-web-review.mts'
import {
  assertInitialSpeechModel,
  assertUploadRejections,
  saveRetranscribeAndFail,
  transcribeTenSecondSample,
} from './support/jm-004-transcription-web-ten-second.mts'
import {
  assertNoSecretLeak,
  assertViewerReadonly,
  openViewerNarration,
} from './support/jm-004-transcription-web-viewer.mts'
import { clickAndAwait } from './support/sh-004-models-web-flow.mts'

let services: NarrationWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startNarrationWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('JM-004 10 秒重复口播：上传、进度、两遍台词、回听、标点预览、人工校订与备份', async ({ page }) => {
  const blocked: string[] = []
  await installJm004MediaProbe(page)
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  const taskId = await createJm004Task(page)
  await assertInitialSpeechModel(page)
  await assertUploadRejections(page)
  await uploadJm004Benchmark(page, services)
  await assertHotwordBoundaries(page, traffic)
  const transcriptions = () =>
    services.simulator.requests.filter((request) => request.path === '/v1/speech/transcriptions')
  const denied = await clickAndAwait(
    page,
    page.getByTestId('transcription-start-button'),
    'POST',
    '/transcribe',
    409,
  )
  expect(await denied.json()).toMatchObject({ code: 'PRICING_RULE_MISSING' })
  expect(transcriptions()).toHaveLength(0)
  await configureNarrationSpeechBudget(services, 'speech.transcribe')
  setTenSecondScenario(services)
  try {
    await transcribeTenSecondSample(page)
    expect(transcriptions()).toHaveLength(1)
    await previewPunctuationOnly(page, traffic)
    await jm004Screenshot(page, '04-punctuation-preview.png')
    await reloadAndReopenTask(page, services, taskId)
    await saveRetranscribeAndFail(page, services, taskId)
    expect(blocked).toEqual([])
    await assertNoSecretLeak(page, traffic, services)
  } finally {
    services.simulator.setSpeechScenario(undefined)
  }
})

test('JM-004 只读成员可查看转写原文与校对信息，但所有写控件禁用且无写请求', async ({ page }) => {
  const blocked: string[] = []
  await installJm004MediaProbe(page)
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  await loginNarration(page, services, services.viewerEmail)
  await openViewerNarration(page, services)
  await assertViewerReadonly(page, services, traffic)
  await jm004Screenshot(page, '08-viewer-readonly.png')
  expect(blocked).toEqual([])
  await assertNoSecretLeak(page, traffic, services)
})
