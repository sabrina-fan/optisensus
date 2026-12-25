import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import {
  STUDIO_REVISED_SCRIPT,
  STUDIO_SCRIPT,
  syntheticSpeechWav,
} from '../../../api/test/support/book-studio-fixture.mts'
import { openStudio, uploadAudio, uploadPdf } from './cy-011-book-studio-flow.mts'
import type { QaCyServices } from './qa-cy-web-services.mts'
import { qaShot } from './qa-cy-evidence.mts'
import {
  fetchBookDownloads,
  probeQaFilm,
  sha256Hex,
  verifyBookPackage,
  verifyQaFilmPlaying,
} from './qa-cy-media-checks.mts'

export type QaBookContext = {
  bookId: string
  draftId: string
  audioBytes: Buffer
  audioSha: string
  firstExportId: string
  firstHashes: { film: string; srt: string; zip: string }
}

function studioView(services: QaCyServices, projectId: string) {
  return {
    apiBase: services.apiBase,
    webBase: services.webBase,
    allowedOrigins: services.allowedOrigins,
    email: services.email,
    password: services.password,
    workspaceId: services.workspaceId,
    projectId,
    platform: services.platform as never,
    close: async () => {
      await services.close()
    },
  }
}

export async function qaWaitStudioReady(page: Page): Promise<void> {
  await expect(page.getByTestId('book-studio-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('book-studio-loading')).toHaveCount(0, { timeout: 30000 })
}

export async function openQaBookStudio(page: Page, services: QaCyServices, projectId: string): Promise<void> {
  await openStudio(page, studioView(services, projectId))
  await qaWaitStudioReady(page)
}

async function qaGenerateFirstDraft(page: Page): Promise<{ draftId: string; bookId: string }> {
  await uploadPdf(page)
  const bookId = await page.getByTestId('book-studio-book-select').inputValue()
  assert.ok(bookId, '导入后应选中新书')
  await page.getByTestId('book-studio-generate-ideas').click()
  const ideas = page.getByTestId('book-studio-idea')
  await expect.poll(() => ideas.count(), { timeout: 30000 }).toBeGreaterThanOrEqual(3)
  await ideas.first().getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  const draftId = (await draft.getAttribute('data-draft-id')) ?? ''
  assert.ok(draftId)
  return { draftId, bookId }
}

export async function qaWriteScriptAndAudio(page: Page, script: string, audioBytes: Buffer): Promise<string> {
  const draft = page.getByTestId('book-studio-draft')
  await page.getByTestId('book-studio-script-input').fill(script)
  await page.getByTestId('book-studio-category-select').selectOption('mixed')
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await uploadAudio(page, audioBytes)
  await expect(draft).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('book-studio-alignment-notice')).toContainText('配音已更新')
  const audioSha = (await page.getByTestId('book-studio-audio').getAttribute('data-sha256')) ?? ''
  assert.match(audioSha, /^[0-9a-f]{64}$/u)
  return audioSha
}

async function lockAndPrepareLayouts(page: Page): Promise<void> {
  await page.getByTestId('book-studio-lock').click()
  const locked = page.getByTestId('book-studio-locked-summary')
  await expect(locked).toBeVisible()
  await expect(locked).toHaveAttribute('data-duration', '8.4')
  await expect(locked).toHaveAttribute('data-frames', '252')
  await expect(page.getByTestId('book-studio-caption').first()).toContainText('今天天气很好')
  await page.getByTestId('book-studio-generate-layouts').click()
  await expect(page.getByTestId('book-studio-layout')).toHaveCount(3)
  const previews = page.getByTestId('book-studio-layout-preview')
  await expect
    .poll(
      () =>
        previews.evaluateAll((nodes) =>
          nodes.every((node) => {
            const image = node as HTMLImageElement
            return image.complete && image.naturalWidth > 0
          }),
        ),
      { timeout: 30000 },
    )
    .toBe(true)
}

async function chooseApproveAndFinal(page: Page, option: '0' | '1' | '2'): Promise<Locator> {
  const layout = page.locator(`[data-testid="book-studio-layout"][data-option="${option}"]`)
  await layout.getByTestId('book-studio-choose-layout').click()
  await expect(layout).toHaveAttribute('data-selected', 'true')
  await page.getByTestId('book-studio-approve').click()
  const approved = page.getByTestId('book-studio-approved')
  await expect(approved).toHaveAttribute('data-option', option)
  await expect(page.getByTestId('book-studio-final')).toBeEnabled()
  await page.getByTestId('book-studio-final').click()
  return page.locator(`[data-testid="book-studio-export"]`).first()
}

async function exportForRevision(page: Page, revision: string): Promise<Locator> {
  const card = page
    .locator('[data-testid="book-studio-export"]')
    .filter({ has: page.locator(`[data-testid="book-studio-film"][data-revision="${revision}"]`) })
  await expect(card).toHaveCount(1, { timeout: 180000 })
  await expect(card.getByTestId('book-studio-film')).toBeVisible()
  return card
}

async function assertFilmAndPackage(input: {
  card: Locator
  revision: 2 | 3
  script: string
  option: 1 | 2
  audioBytes: Buffer
}): Promise<{ hashes: { film: string; srt: string; zip: string }; film: Buffer }> {
  const downloads = await fetchBookDownloads(input.card)
  const probed = await probeQaFilm(downloads.film)
  assert.equal(probed.video.codec, 'h264')
  assert.equal(probed.audio.codec, 'aac')
  assert.equal(probed.video.width, 1080)
  assert.equal(probed.video.height, 1920)
  assert.equal(probed.video.frames, 252)
  assert.ok(probed.duration >= 8.35 && probed.duration <= 8.65, `成片时长异常 ${probed.duration}`)
  assert.ok(probed.audio.duration >= 8.35, `完整配音尾部被截断 ${probed.audio.duration}`)
  await verifyBookPackage({
    zipBytes: downloads.zip,
    revision: input.revision,
    script: input.script,
    audioBytes: input.audioBytes,
    option: input.option,
  })
  assert.match(downloads.srt.toString('utf8'), /今天天气很好/u)
  return {
    hashes: {
      film: sha256Hex(downloads.film),
      srt: sha256Hex(downloads.srt),
      zip: sha256Hex(downloads.zip),
    },
    film: downloads.film,
  }
}

async function createAndFinalizeFirst(page: Page): Promise<QaBookContext> {
  const { draftId, bookId } = await qaGenerateFirstDraft(page)
  const audioBytes = syntheticSpeechWav()
  const audioSha = await qaWriteScriptAndAudio(page, STUDIO_SCRIPT, audioBytes)
  await lockAndPrepareLayouts(page)
  await qaShot(page, 'book-01-locked-layouts.png')
  await expect(page.getByTestId('book-studio-final')).toBeDisabled()
  await chooseApproveAndFinal(page, '1')
  const exportCard = await exportForRevision(page, '2')
  const firstExportId = (await exportCard.getAttribute('data-export-id')) ?? ''
  assert.ok(firstExportId)
  await verifyQaFilmPlaying(exportCard, '2', '1')
  const verified = await assertFilmAndPackage({
    card: exportCard,
    revision: 2,
    script: STUDIO_SCRIPT,
    option: 1,
    audioBytes,
  })
  await qaShot(page, 'book-02-first-film.png')
  return {
    bookId,
    draftId,
    audioBytes,
    audioSha,
    firstExportId,
    firstHashes: verified.hashes,
  }
}

async function reloadAndSelectBook(page: Page, services: QaCyServices, bookId: string): Promise<void> {
  const url = page.url()
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await qaWaitStudioReady(page)
  const select = page.getByTestId('book-studio-book-select')
  if ((await select.inputValue()) !== bookId) {
    await select.selectOption(bookId)
    await expect(page.getByTestId('book-studio-book')).toBeVisible()
  }
  void services
}

async function checkReloadPersistence(page: Page, services: QaCyServices, ctx: QaBookContext): Promise<void> {
  const selectedBook = page.getByTestId('book-studio-book-select')
  if ((await selectedBook.inputValue()) !== ctx.bookId) {
    await selectedBook.selectOption(ctx.bookId)
  }
  await page.reload({ waitUntil: 'domcontentloaded' })
  await qaWaitStudioReady(page)
  if ((await page.getByTestId('book-studio-book-select').inputValue()) !== ctx.bookId) {
    await page.getByTestId('book-studio-book-select').selectOption(ctx.bookId)
  }
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('book-studio-approved')).toHaveAttribute('data-option', '1')
  const oldCard = await exportForRevision(page, '2')
  await expect(oldCard).toHaveAttribute('data-export-id', ctx.firstExportId)
  const reloaded = await fetchBookDownloads(oldCard)
  assert.equal(sha256Hex(reloaded.film), ctx.firstHashes.film)
  assert.equal(sha256Hex(reloaded.srt), ctx.firstHashes.srt)
  assert.equal(sha256Hex(reloaded.zip), ctx.firstHashes.zip)
  await qaShot(page, 'book-03-reloaded-persisted.png')
  void services
}

async function reviseScriptInvalidates(page: Page, ctx: QaBookContext): Promise<void> {
  const draft = page.getByTestId('book-studio-draft')
  await page.getByTestId('book-studio-script-input').fill(STUDIO_REVISED_SCRIPT)
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '3')
  const notice = page.getByTestId('book-studio-alignment-notice')
  await expect(notice).toContainText('原音频已保留')
  await expect(notice).toContainText('原对齐结果已失效')
  const audio = page.getByTestId('book-studio-audio')
  await expect(audio).toHaveAttribute('data-duration', '8.4')
  await expect(audio).toHaveAttribute('data-sha256', ctx.audioSha)
  await expect(page.getByTestId('book-studio-approved')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-layout-stale')).toBeVisible()
  await expect(page.getByTestId('book-studio-final')).toBeDisabled()
  await expect(page.locator('[data-testid="book-studio-export"]')).toHaveCount(1)
  await qaShot(page, 'book-04-script-invalidated.png')
}

async function checkInvalidationReloaded(
  page: Page,
  services: QaCyServices,
  ctx: QaBookContext,
): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await qaWaitStudioReady(page)
  if ((await page.getByTestId('book-studio-book-select').inputValue()) !== ctx.bookId) {
    await page.getByTestId('book-studio-book-select').selectOption(ctx.bookId)
  }
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '3')
  await expect(page.getByTestId('book-studio-audio')).toHaveAttribute('data-sha256', ctx.audioSha)
  await expect(page.getByTestId('book-studio-approved')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-final')).toBeDisabled()
  const oldCard = page.locator(`[data-testid="book-studio-export"][data-export-id="${ctx.firstExportId}"]`)
  await expect(oldCard).toHaveCount(1)
  const oldDownloads = await fetchBookDownloads(oldCard)
  assert.equal(sha256Hex(oldDownloads.film), ctx.firstHashes.film)
  assert.equal(sha256Hex(oldDownloads.zip), ctx.firstHashes.zip)
  void services
}

async function rebindSecondFinal(
  page: Page,
  services: QaCyServices,
  ctx: QaBookContext,
): Promise<{ secondExportId: string; secondFilm: Buffer }> {
  await page.getByTestId('book-studio-lock').click()
  await expect(page.getByTestId('book-studio-locked-summary')).toBeVisible()
  await page.getByTestId('book-studio-generate-layouts').click()
  await expect(page.getByTestId('book-studio-layout')).toHaveCount(3)
  await chooseApproveAndFinal(page, '2')
  const secondCard = await exportForRevision(page, '3')
  const secondExportId = (await secondCard.getAttribute('data-export-id')) ?? ''
  assert.ok(secondExportId)
  assert.notEqual(secondExportId, ctx.firstExportId)
  await expect(page.getByTestId('book-studio-export')).toHaveCount(2)
  await expect(
    page.locator(`[data-testid="book-studio-export"][data-export-id="${ctx.firstExportId}"]`),
  ).toHaveCount(1)
  await verifyQaFilmPlaying(secondCard, '3', '2')
  const verified = await assertFilmAndPackage({
    card: secondCard,
    revision: 3,
    script: STUDIO_REVISED_SCRIPT,
    option: 2,
    audioBytes: ctx.audioBytes,
  })
  await qaShot(page, 'book-05-rebound-film-old-kept.png')
  void services
  return { secondExportId, secondFilm: verified.film }
}

export async function runQaStepwiseBook(
  page: Page,
  services: QaCyServices,
  projectId: string,
): Promise<{ ctx: QaBookContext; secondExportId: string; secondFilm: Buffer }> {
  await openQaBookStudio(page, services, projectId)
  const ctx = await createAndFinalizeFirst(page)
  await reloadAndSelectBook(page, services, ctx.bookId)
  await checkReloadPersistence(page, services, ctx)
  await reviseScriptInvalidates(page, ctx)
  await checkInvalidationReloaded(page, services, ctx)
  const { secondExportId, secondFilm } = await rebindSecondFinal(page, services, ctx)
  return { ctx, secondExportId, secondFilm }
}
