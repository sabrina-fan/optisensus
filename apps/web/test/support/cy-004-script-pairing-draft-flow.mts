import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import {
  CORRECTED_SENTENCE,
  MANUSCRIPT_FAILED,
  MANUSCRIPT_VOICE,
  VIDEO_FILES,
  videoCard,
} from './cy-004-script-pairing-flow.mts'
import {
  boardVideo,
  readPairingBoard,
  scriptPairingScreenshot,
  sha256Hex,
  syntheticVideo,
  type ScriptPairingWebServices,
} from './cy-004-script-pairing-web-services.mts'

function draftOf(page: Page, fileName: string): Locator {
  return videoCard(page, fileName).getByTestId('pairing-draft')
}

function sentenceLocator(draft: Locator, index: number): Locator {
  return draft.locator(`[data-testid="pairing-draft-sentence"][data-index="${index}"]`)
}

function wordLocator(sentence: Locator, index: number): Locator {
  return sentence.locator(`[data-testid="pairing-draft-word"][data-index="${index}"]`)
}

async function assertCleanSentence(draft: Locator): Promise<void> {
  const sentence = sentenceLocator(draft, 0)
  await expect(sentence).toHaveAttribute('data-begin-ms', '0')
  await expect(sentence).toHaveAttribute('data-end-ms', '2400')
  await expect(sentence).toHaveAttribute('data-timing-gap', 'false')
  await expect(sentence).toHaveAttribute('data-review-required', 'false')
  await expect(sentence).toHaveAttribute('data-review-reasons', '')
  await expect(sentence).toContainText('今天天氣很好，')
  await expect(sentence.getByTestId('pairing-review-badge')).toHaveCount(0)
  const words = sentence.getByTestId('pairing-draft-word')
  await expect(words).toHaveCount(3)
  for (const word of await words.all()) {
    await expect(word).toHaveAttribute('data-review-required', 'false')
  }
  const word = wordLocator(sentence, 0)
  await expect(word).toHaveAttribute('data-text', '今天')
  await expect(word).toHaveAttribute('data-begin-ms', '0')
  await expect(word).toHaveAttribute('data-end-ms', '700')
  await expect(word).toHaveAttribute('data-confidence', '0.99')
  await expect(word).toHaveAttribute('data-timing-gap', 'false')
}

async function assertGapSentence(draft: Locator): Promise<void> {
  const sentence = sentenceLocator(draft, 1)
  await expect(sentence).toHaveAttribute('data-begin-ms', '6000')
  await expect(sentence).toHaveAttribute('data-end-ms', '8400')
  await expect(sentence).toHaveAttribute('data-review-required', 'true')
  await expect(sentence).toHaveAttribute('data-review-reasons', 'missing_word_timing,missing_confidence')
  await expect(sentence).toContainText('今天天氣很好，')
  await expect(sentence.getByTestId('pairing-review-badge')).toHaveCount(1)
  await expect(sentence.getByTestId('pairing-review-badge')).toHaveText('待核')
  await expect(sentence.getByTestId('pairing-sentence-reasons')).toContainText('missing_word_timing')
  await expect(sentence.getByTestId('pairing-sentence-reasons')).toContainText('missing_confidence')
  const words = sentence.getByTestId('pairing-draft-word')
  await expect(words).toHaveCount(3)
  await assertMissingWord(wordLocator(sentence, 1))
  const before = wordLocator(sentence, 0)
  await expect(before).toHaveAttribute('data-begin-ms', '6000')
  await expect(before).toHaveAttribute('data-end-ms', '6700')
  await expect(before).toHaveAttribute('data-confidence', '0.97')
  await expect(before).toHaveAttribute('data-review-required', 'false')
  const after = wordLocator(sentence, 2)
  await expect(after).toHaveAttribute('data-begin-ms', '7400')
  await expect(after).toHaveAttribute('data-end-ms', '8400')
  await expect(after).toHaveAttribute('data-confidence', '0.95')
  await expect(after).toHaveAttribute('data-review-required', 'false')
}

async function assertMissingWord(word: Locator): Promise<void> {
  await expect(word).toHaveAttribute('data-text', '天氣')
  await expect(word).toHaveAttribute('data-begin-ms', '')
  await expect(word).toHaveAttribute('data-end-ms', '')
  await expect(word).toHaveAttribute('data-timing-gap', 'true')
  await expect(word).toHaveAttribute('data-timing-reason', 'missing_word_timing')
  await expect(word).toHaveAttribute('data-confidence', '')
  await expect(word).toHaveAttribute('data-review-required', 'true')
  await expect(word).toHaveAttribute('data-review-reasons', 'missing_word_timing,missing_confidence')
  await expect(word.getByTestId('pairing-word-review-badge')).toHaveText('待核')
  await expect(word).toContainText('缺失')
  await expect(word).toContainText('missing_word_timing')
}

async function assertReadyEvidence(draft: Locator): Promise<void> {
  await expect(draft).toHaveAttribute('data-status', 'ready')
  await expect(draft).toHaveAttribute('data-review-required', 'true')
  await expect(draft).toHaveAttribute('data-error-code', '')
  const summary = draft.getByTestId('pairing-review-summary')
  await expect(summary).toHaveAttribute('data-reasons', 'missing_word_timing,missing_confidence')
  await expect(summary).toContainText('待核：')
  await expect(summary).toContainText('missing_word_timing')
  await expect(summary).toContainText('missing_confidence')
  const original = draft.getByTestId('pairing-draft-original')
  await expect(original).toHaveAttribute('data-schema-version', '1.0')
  await expect(original).toHaveAttribute('data-sentence-count', '2')
  await expect(original).toHaveAttribute('data-word-count', '6')
  await expect(original).toHaveAttribute('data-gap-count', '1')
  await expect(original).toHaveAttribute('data-review-required', 'true')
  await expect(draft.getByTestId('pairing-draft-sentence')).toHaveCount(2)
  await expect(draft.getByTestId('pairing-draft-word')).toHaveCount(6)
  await expect(draft.getByTestId('pairing-review-badge')).toHaveCount(1)
  await expect(draft.getByTestId('pairing-word-review-badge')).toHaveCount(1)
  await expect(draft.getByTestId('pairing-timing-gaps')).toContainText('missing_word_timing')
  await expect(draft.getByTestId('pairing-timing-gaps')).toContainText('天氣')
  await assertCleanSentence(draft)
  await assertGapSentence(draft)
}

async function assertSpeechRequests(
  services: ScriptPairingWebServices,
  transcriptionId: string,
): Promise<void> {
  const requests = services.speechSimulator.requests
  const submit = requests.find(
    (record) => record.method === 'POST' && record.path === '/v1/speech/transcriptions',
  )
  assert.ok(submit, '应有提交转写请求')
  const body = submit.body as {
    idempotencyKey: string
    model: { purpose: string; profileKey: string; parameters: Record<string, unknown> }
    source: {
      readGrant: {
        url: string
        expiresAt: string
        sha256: string
        byteSize: number
        objectVersion: string
      }
    }
  }
  assert.equal(body.model.purpose, 'speech.transcribe')
  assert.equal(body.model.profileKey, 'speech-a-basic')
  assert.deepEqual(body.model.parameters, { language: 'zh', punctuation: true })
  assert.match(body.idempotencyKey, /^pairing-[0-9a-f-]{36}$/u)
  const voice = boardVideo(await readPairingBoard(services), VIDEO_FILES.voice)
  assert.equal(body.source.readGrant.sha256, voice.sha256)
  assert.equal(body.source.readGrant.sha256, sha256Hex(syntheticVideo(3)))
  assert.equal(body.source.readGrant.byteSize, voice.byteSize)
  assert.equal(body.source.readGrant.objectVersion, voice.versionId)
  assert.ok(body.source.readGrant.url.startsWith(services.platform.url))
  assert.ok(Date.parse(body.source.readGrant.expiresAt) > Date.now())
  assert.equal(submit.claims?.ownerNamespace, services.namespace)
  assert.equal(submit.claims?.scope, 'platform.probe speech.execute')
  assert.ok((submit.traceHeader ?? '').length > 0)
  const read = requests.find(
    (record) => record.method === 'GET' && record.path === `/v1/speech/transcriptions/${transcriptionId}`,
  )
  assert.ok(read, '应有刷新读取请求')
  assert.equal(read.claims?.scope, 'platform.probe speech.read')
}

export async function transcribeAndReview(page: Page, services: ScriptPairingWebServices): Promise<void> {
  const voice = videoCard(page, VIDEO_FILES.voice)
  await voice.getByTestId('pairing-transcribe').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('已提交转写任务')
  const draft = draftOf(page, VIDEO_FILES.voice)
  await expect(draft).toHaveAttribute('data-status', 'generating')
  const transcriptionId = (await draft.getAttribute('data-transcription-id')) ?? ''
  assert.match(transcriptionId, /^spc_sim_\d+$/u)
  await expect(draft.getByTestId('pairing-draft-generating')).toContainText(transcriptionId)
  await scriptPairingScreenshot(page, '05-transcription-generating.png')
  await voice.getByTestId('pairing-refresh-draft').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('底稿已刷新')
  await expect(draft).toHaveAttribute('data-transcription-id', transcriptionId)
  await expect(draft).toHaveAttribute('data-revision', '0')
  await assertReadyEvidence(draft)
  await assertSpeechRequests(services, transcriptionId)
  await scriptPairingScreenshot(page, '06-ready-with-review.png')
}

async function assertCorrectedBox(draft: Locator, expectedText: string): Promise<void> {
  const corrected = draft.getByTestId('pairing-corrected')
  await expect(corrected).toHaveAttribute('data-revision', '1')
  await expect(corrected.getByTestId('pairing-corrected-sentence')).toHaveCount(2)
  await expect(corrected.getByTestId('pairing-corrected-sentence').nth(0)).toHaveText('今天天氣很好，')
  await expect(corrected.getByTestId('pairing-corrected-sentence').nth(1)).toHaveText(expectedText)
}

export async function correctDraftAndReload(page: Page, services: ScriptPairingWebServices): Promise<void> {
  const draft = draftOf(page, VIDEO_FILES.voice)
  const inputs = draft.getByTestId('pairing-sentence-input')
  await expect(inputs).toHaveCount(2)
  await expect(inputs.nth(0)).toHaveValue('今天天氣很好，')
  await expect(inputs.nth(1)).toHaveValue('今天天氣很好，')
  await inputs.nth(1).fill(CORRECTED_SENTENCE)
  await draft.getByTestId('pairing-save-corrections').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('校订已保存，底稿已重新打开')
  await expect(draft).toHaveAttribute('data-revision', '1')
  await assertReadyEvidence(draft)
  await assertCorrectedBox(draft, CORRECTED_SENTENCE)
  await expect(inputs.nth(1)).toHaveValue(CORRECTED_SENTENCE)
  const voice = boardVideo(await readPairingBoard(services), VIDEO_FILES.voice)
  assert.equal(voice.manuscript, MANUSCRIPT_VOICE)
  assert.equal(voice.draft?.revision, 1)
  assert.equal(voice.draft?.corrected?.sentences[1]?.text, CORRECTED_SENTENCE)
  assert.equal(voice.draft?.original?.reviewRequired, true)
  await scriptPairingScreenshot(page, '07-corrected-reopened.png')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('script-pairing-page')).toBeVisible()
  await expect(page.getByTestId('pairing-video-item')).toHaveCount(4)
  const reloadedCard = videoCard(page, VIDEO_FILES.voice)
  await expect(reloadedCard).toHaveAttribute('data-draft-status', 'ready')
  await expect(reloadedCard).toHaveAttribute('data-manuscript', 'true')
  const reloaded = reloadedCard.getByTestId('pairing-draft')
  await expect(reloaded).toHaveAttribute('data-status', 'ready')
  await expect(reloaded).toHaveAttribute('data-revision', '1')
  await expect(reloadedCard.getByTestId('pairing-manuscript-input')).toHaveValue(MANUSCRIPT_VOICE)
  await expect(reloaded.getByTestId('pairing-sentence-input').nth(1)).toHaveValue(CORRECTED_SENTENCE)
  await assertReadyEvidence(reloaded)
  await assertCorrectedBox(reloaded, CORRECTED_SENTENCE)
  await scriptPairingScreenshot(page, '08-reloaded-persisted.png')
}

async function assertFailedDraft(page: Page, card: Locator, expectedTranscription: string): Promise<void> {
  const draft = card.getByTestId('pairing-draft')
  await expect(draft).toHaveAttribute('data-status', 'failed')
  await expect(draft).toHaveAttribute('data-error-code', 'PLATFORM_UNAVAILABLE')
  await expect(draft).toHaveAttribute('data-transcription-id', expectedTranscription)
  const errorBox = draft.getByTestId('pairing-draft-error')
  await expect(errorBox).toHaveAttribute('data-code', 'PLATFORM_UNAVAILABLE')
  await expect(errorBox).toHaveAttribute('data-retryable', 'true')
  await expect(errorBox).toContainText('PLATFORM_UNAVAILABLE')
  await expect(errorBox).toContainText('可重试')
  await expect(page.getByTestId('pairing-error')).toContainText('业务服务暂不可用')
  await expect(card).toHaveAttribute('data-manuscript', 'true')
  await expect(card.getByTestId('pairing-manuscript-input')).toHaveValue(MANUSCRIPT_FAILED)
  await expect(card).toHaveAttribute('data-pairing-status', 'missing')
}

export async function exerciseFailureAndRecovery(
  page: Page,
  services: ScriptPairingWebServices,
): Promise<void> {
  const card = videoCard(page, VIDEO_FILES.failed)
  await card.getByTestId('pairing-manuscript-input').fill(MANUSCRIPT_FAILED)
  await card.getByTestId('pairing-save-manuscript').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('已保存手稿')
  services.speechSimulator.failNext(503, 'MODEL_UNAVAILABLE')
  await card.getByTestId('pairing-transcribe').click()
  await assertFailedDraft(page, card, '')
  const failedDraft = card.getByTestId('pairing-draft')
  await expect(failedDraft).toHaveAttribute('data-revision', '0')
  await expect(failedDraft.getByTestId('pairing-draft-original')).toHaveCount(0)
  await scriptPairingScreenshot(page, '09-transcription-failed-retained.png')
  await card.getByTestId('pairing-transcribe').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('已提交转写任务')
  await expect(page.getByTestId('pairing-error')).toHaveCount(0)
  const draft = card.getByTestId('pairing-draft')
  await expect(draft).toHaveAttribute('data-status', 'generating')
  const transcriptionId = (await draft.getAttribute('data-transcription-id')) ?? ''
  assert.match(transcriptionId, /^spc_sim_\d+$/u)
  await card.getByTestId('pairing-refresh-draft').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('底稿已刷新')
  await assertReadyEvidence(draft)
  await expect(card.getByTestId('pairing-manuscript-input')).toHaveValue(MANUSCRIPT_FAILED)
  await scriptPairingScreenshot(page, '10-failure-recovered-ready.png')
  services.speechSimulator.failNext(503, 'MODEL_UNAVAILABLE')
  await card.getByTestId('pairing-refresh-draft').click()
  await assertFailedDraft(page, card, transcriptionId)
  await expect(draft).toHaveAttribute('data-revision', '0')
  await expect(draft.getByTestId('pairing-draft-original')).toBeVisible()
  await expect(draft.getByTestId('pairing-draft-word')).toHaveCount(6)
  await expect(draft.getByTestId('pairing-word-review-badge')).toHaveCount(1)
  await scriptPairingScreenshot(page, '11-refresh-failed-retained.png')
  await card.getByTestId('pairing-refresh-draft').click()
  await expect(page.getByTestId('pairing-notice')).toContainText('底稿已刷新')
  await expect(page.getByTestId('pairing-error')).toHaveCount(0)
  await assertReadyEvidence(draft)
  await scriptPairingScreenshot(page, '12-final-state.png')
}

export async function assertFinalBoard(services: ScriptPairingWebServices): Promise<void> {
  const board = await readPairingBoard(services)
  assert.equal(board.videos.length, 4)
  assert.equal(board.scripts.length, 4)
  assert.deepEqual(
    board.unmatchedScripts.map((item) => item.fileName),
    ['garden.txt', 'extra.md'],
  )
  const garden = boardVideo(board, VIDEO_FILES.garden)
  assert.equal(garden.pairing.status, 'selected')
  assert.equal(garden.pairing.candidates.length, 2)
  assert.ok(garden.pairing.candidates.some((item) => item.fileName === 'garden.md'))
  assert.ok(garden.pairing.candidates.some((item) => item.fileName === 'garden.txt'))
  const meadow = boardVideo(board, VIDEO_FILES.meadow)
  assert.equal(meadow.pairing.status, 'auto_matched')
  const voice = boardVideo(board, VIDEO_FILES.voice)
  assert.equal(voice.manuscript, MANUSCRIPT_VOICE)
  const voiceDraft = voice.draft
  assert.ok(voiceDraft)
  const voiceCorrected = voiceDraft.corrected
  assert.ok(voiceCorrected)
  const voiceOriginal = voiceDraft.original
  assert.ok(voiceOriginal)
  assert.equal(voiceDraft.status, 'ready')
  assert.equal(voiceDraft.revision, 1)
  assert.equal(voiceCorrected.sentences[1]?.text, CORRECTED_SENTENCE)
  assert.equal(voiceOriginal.reviewRequired, true)
  const failed = boardVideo(board, VIDEO_FILES.failed)
  assert.equal(failed.manuscript, MANUSCRIPT_FAILED)
  const failedDraft = failed.draft
  assert.ok(failedDraft)
  const failedOriginal = failedDraft.original
  assert.ok(failedOriginal)
  assert.equal(failedDraft.status, 'ready')
  assert.equal(failedOriginal.reviewRequired, true)
  assert.equal(failedDraft.error, null)
}
