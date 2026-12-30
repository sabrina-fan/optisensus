import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGameArtSearchUrl } from '../src/cy-cc0/protocol.ts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { creationDraftOf } from './support/book-studio-creation-evidence-assert.mts'
import { assertError, verifyPlayableFilm } from './support/book-studio-http-assert.mts'
import {
  createCreation,
  createDraftWithAudio,
  creationBookOf,
} from './support/book-studio-creation-http-support.mts'
import {
  finalizeStudioDraft,
  importStudioBook,
  requestStudio,
  snapshotStudio,
} from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { bundleFixture } from './support/bundle-fixtures.mts'
import { independentDecodeAudio, rmsDbBetween } from './support/sound-http-media.mts'
import { syntheticExternalAudio } from './support/sound-http-fixtures.mts'
import { flowAdminRequest } from './support/platform-admin-http.mts'
import { revokeEntitlement } from './support/permissions-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'

const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')

function searchPage(word: string, slugs: readonly string[]) {
  return [
    `<input name="keys" value="${word}">`,
    '<option value="13" selected="selected">Sound Effect</option>',
    '<option value="4" selected="selected">CC0</option>',
    ...slugs.map((slug) => `<span class="art-preview-title"><a href="/content/${slug}">${slug}</a></span>`),
  ].join('')
}

function soundPage(input: { license: 'cc0' | 'by'; bytes: Buffer; title?: string; author?: string }) {
  const slug = 'cy-accepted-mouse'
  const license =
    input.license === 'cc0'
      ? '<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a>'
      : '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>'
  return [
    `<h1 class="page-title">${input.title ?? 'Synthetic Mouse Click'}</h1>`,
    `<div class="field field-name-field-art-author"><div><a href="/users/qa">${input.author ?? 'QA Author'}</a></div></div>`,
    '<div class="field field-name-field-art-type"><div>Sound Effect</div></div>',
    `<div class="field field-name-field-art-license"><div>${license}</div></div>`,
    `<div class="field field-name-field-art-files"><div><a href="https://opengameart.org/sites/default/files/${slug}.wav" data-size="${input.bytes.length}" data-sha256="${sha256(input.bytes)}">mouse-click.wav</a></div></div>`,
    '<div class="field field-name-field-art-tags"><div>mouse click</div></div>',
  ].join('')
}

function fixtureResponses(options: { mode: 'cc0' | 'by' | 'rate-limited'; audio: Buffer }) {
  const mouse = openGameArtSearchUrl('mouse')
  const swish = openGameArtSearchUrl('swish')
  const interfaceSearch = openGameArtSearchUrl('interface')
  const page = 'https://opengameart.org/content/cy-accepted-mouse'
  const audioUrl = 'https://opengameart.org/sites/default/files/cy-accepted-mouse.wav'
  const html = (value: string) => ({
    status: 200,
    headers: { 'content-type': 'text/html' },
    bodyBase64: Buffer.from(value).toString('base64'),
  })
  return {
    [mouse]:
      options.mode === 'rate-limited'
        ? { status: 429, headers: {}, bodyBase64: '' }
        : html(searchPage('mouse', ['cy-accepted-mouse'])),
    [swish]: html(searchPage('swish', [])),
    [interfaceSearch]: html(searchPage('interface', [])),
    [page]: html(soundPage({ license: options.mode === 'by' ? 'by' : 'cc0', bytes: options.audio })),
    [audioUrl]: {
      status: 200,
      headers: { 'content-type': 'audio/wav', 'content-length': String(options.audio.length) },
      bodyBase64: options.audio.toString('base64'),
    },
  }
}

function soundOf(film: object) {
  assert.ok('creationSound' in film)
  assert.ok(film.creationSound && typeof film.creationSound === 'object')
  const value = film.creationSound as Record<string, unknown>
  assert.ok(Array.isArray(value.externalSounds))
  return {
    profile: value.profile,
    search: value.search,
    externalSounds: value.externalSounds as Record<string, unknown>[],
  }
}

test('CY-CC0-CATALOG 受控目录同步、幂等、失败回退与撤权后成片保护', { timeout: 360000 }, async (t) => {
  const setup = await prepareStudio(t)
  const flow = studioActions(setup)
  await assertRejected(flow)
  const onlineFilm = await assertReady(flow)
  await assertLimited(flow)
  await assertRevoked(flow, onlineFilm.sha256)
})
async function prepareStudio(t: import('node:test').TestContext) {
  const files = bundleFixture()
  t.after(files.close)
  const scratch = mkdtempSync(join(tmpdir(), 'cy-cc0-http-'))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const cacheRoot = join(scratch, 'cache')
  const fixtureFile = join(scratch, 'protocol-fixture.json')
  const audio = syntheticExternalAudio()
  const writeFixture = (mode: 'cc0' | 'by' | 'rate-limited', sample = audio) =>
    writeFileSync(
      fixtureFile,
      JSON.stringify({ formatVersion: 1, responses: fixtureResponses({ mode, audio: sample }) }),
    )
  writeFixture('by')
  const h = await startBookStudioApiHarness({
    apiEnv: {
      OPTISENSUS_BUNDLE_ROOT: files.root,
      OPTISENSUS_CY_CC0_CATALOG_ENABLED: 'true',
      OPTISENSUS_CY_CC0_MODE: 'fixture',
      OPTISENSUS_CY_CC0_AUTO_SYNC: 'false',
      OPTISENSUS_CY_CC0_CACHE_ROOT: cacheRoot,
      OPTISENSUS_CY_CC0_FIXTURE_FILE: fixtureFile,
    },
  })
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'cycc0http', 'cy')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  return { ctx, group, book, draft, writeFixture, files, audio }
}
function studioActions(setup: Awaited<ReturnType<typeof prepareStudio>>) {
  const { ctx, group, book, draft } = setup
  const refresh = () =>
    requestStudio(ctx, group, book.id, {
      method: 'POST',
      suffix: '/creation/sound-catalog/refresh',
    })
  const readCatalog = async () => {
    const response = await requestStudio(ctx, group, book.id, { method: 'GET', suffix: '/creation' })
    assert.equal(response.status, 200, response.text)
    return ((response.body as { creation: Record<string, unknown> }).creation.soundCatalog ?? null) as Record<
      string,
      unknown
    > | null
  }
  const cyBatches = async () => {
    const response = await flowAdminRequest(ctx, '/v1/admin/bundles')
    assert.equal(response.status, 200, response.text)
    const batches = (response.body as { batches: Record<string, unknown>[] }).batches
    return batches.filter((batch) => batch.source === 'cy-cc0')
  }
  const create = async (soundOnline: boolean) => {
    const response = await createCreation(ctx, group, book.id, draft.id, {
      mode: 'pick',
      styleIds: ['STY-02'],
      soundProfile: 'natural',
      soundOnline,
    })
    assert.equal(response.status, 200, response.text)
    return creationBookOf(response)
  }

  return { ...setup, refresh, readCatalog, cyBatches, create }
}
type Flow = ReturnType<typeof studioActions>
async function assertRejected({ writeFixture, readCatalog, refresh, cyBatches, files, create, draft }: Flow) {
  const before = await readCatalog()
  assert.equal(before?.configured, true)
  assert.equal(before?.mode, 'fixture')
  assert.equal(before?.onlineEnabled, false)
  assert.equal(before?.fixture, true)
  assert.equal(before?.canRefresh, true)
  assert.equal(before?.itemCount, 0)

  const rejected = await refresh()
  assert.equal(rejected.status, 200, rejected.text)
  assert.equal((rejected.body as { soundCatalog: Record<string, unknown> }).soundCatalog.state, 'ready')
  assert.equal((rejected.body as { soundCatalog: Record<string, unknown> }).soundCatalog.itemCount, 0)
  assert.deepEqual(await cyBatches(), [])
  assert.deepEqual(readdirSync(join(files.root, 'objects')), [])

  writeFixture('cc0', Buffer.from('RIFF0000WAVEinvalid'))
  const damaged = await refresh()
  assert.equal(damaged.status, 200)
  assert.equal((await readCatalog())?.itemCount, 0)
  assert.deepEqual(await cyBatches(), [])
  assert.deepEqual(readdirSync(join(files.root, 'objects')), [])
  const fallbackBook = await create(true)
  const fallbackFilm = creationDraftOf(fallbackBook, draft.id).exports.at(-1)!
  assert.equal(soundOf(fallbackFilm).search, 'fixture')
  assert.equal(soundOf(fallbackFilm).externalSounds.length, 0)
  await verifyPlayableFilm(fallbackFilm, draft.revision, 1)
}
async function assertReady({ ctx, writeFixture, refresh, cyBatches, files, audio, create, draft }: Flow) {
  writeFixture('cc0')
  const ready = await refresh()
  assert.equal(ready.status, 200, ready.text)
  const readyStatus = (ready.body as { soundCatalog: Record<string, unknown> }).soundCatalog
  assert.equal(readyStatus.state, 'ready', JSON.stringify(readyStatus) + '\n' + ctx.output())
  assert.equal(readyStatus.itemCount, 1)
  const firstBatches = await cyBatches()
  assert.equal(firstBatches.length, 1)
  const firstRelease = firstBatches[0]!.release
  assert.equal(firstBatches[0]!.status, 'active')
  assert.deepEqual(readdirSync(join(files.root, 'objects')), [sha256(audio)])

  const repeated = await refresh()
  assert.equal(repeated.status, 200, repeated.text)
  const repeatedBatches = await cyBatches()
  assert.equal(repeatedBatches.length, 1)
  assert.equal(repeatedBatches[0]!.release, firstRelease)

  const onlineBook = await create(true)
  const onlineFilm = creationDraftOf(onlineBook, draft.id).exports.at(-1)!
  const onlineSound = soundOf(onlineFilm)
  assert.equal(onlineSound.search, 'fixture')
  assert.equal(onlineSound.externalSounds.length, 1)
  assert.partialDeepStrictEqual(onlineSound.externalSounds[0], {
    author: 'QA Author',
    license: 'CC0-1.0',
    source: 'https://opengameart.org/content/cy-accepted-mouse',
    sha256: sha256(audio),
    contentType: 'audio/wav',
  })
  assert.match(String(onlineSound.externalSounds[0]!.versionId), /^cycc0_[a-f0-9]{24}$/u)
  const filmBytes = await verifyPlayableFilm(onlineFilm, draft.revision, 1)
  const pcm = independentDecodeAudio(filmBytes)
  assert.ok(rmsDbBetween(pcm, 0, Math.floor(pcm.length / 2)) > -60)

  return onlineFilm
}
async function assertLimited({ writeFixture, refresh, cyBatches, create, draft }: Flow) {
  writeFixture('rate-limited')
  const limited = await refresh()
  assert.equal(limited.status, 200, limited.text)
  const limitedStatus = (limited.body as { soundCatalog: Record<string, unknown> }).soundCatalog
  assert.equal(limitedStatus.state, 'offline')
  assert.equal(limitedStatus.itemCount, 1)
  assert.equal((await cyBatches()).length, 1)
  const offlineBook = await create(true)
  const offlineFilm = creationDraftOf(offlineBook, draft.id).exports.at(-1)!
  assert.equal(soundOf(offlineFilm).search, 'fixture')
  assert.equal(soundOf(offlineFilm).externalSounds.length, 1)
  await verifyPlayableFilm(offlineFilm, draft.revision, 1)
}
async function assertRevoked(
  { ctx, group, book, draft, writeFixture, refresh, cyBatches, create }: Flow,
  onlineSha: string,
) {
  writeFixture('by')
  const revoked = await refresh()
  assert.equal(revoked.status, 200, revoked.text)
  const revokedStatus = (revoked.body as { soundCatalog: Record<string, unknown> }).soundCatalog
  assert.equal(revokedStatus.state, 'ready')
  assert.equal(revokedStatus.itemCount, 0)
  const afterRevokeBatches = await cyBatches()
  assert.equal(afterRevokeBatches.length, 1)
  assert.equal(afterRevokeBatches[0]!.status, 'withdrawn')
  assertError(
    await finalizeStudioDraft(ctx, group, book.id, draft.id),
    409,
    'BOOK_CREATION_SOURCE_UNAVAILABLE',
  )
  const saved = creationDraftOf(creationBookOf(await snapshotStudio(ctx, group, book.id)), draft.id)
  assert.ok(saved.exports.some((entry) => entry.sha256 === onlineSha))

  const localBook = await create(true)
  const localFilm = creationDraftOf(localBook, draft.id).exports.at(-1)!
  assert.equal(soundOf(localFilm).search, 'fixture')
  assert.equal(soundOf(localFilm).externalSounds.length, 0)
  await verifyPlayableFilm(localFilm, draft.revision, 1)
  const confirmed = await finalizeStudioDraft(ctx, group, book.id, draft.id)
  assert.equal(confirmed.status, 200, confirmed.text)
  const confirmedDraft = creationDraftOf(creationBookOf(confirmed), draft.id)
  const confirmedFilm = confirmedDraft.exports.at(-1)!
  const repeatedConfirm = await finalizeStudioDraft(ctx, group, book.id, draft.id)
  assert.equal(repeatedConfirm.status, 200, repeatedConfirm.text)
  assert.equal(
    creationDraftOf(creationBookOf(repeatedConfirm), draft.id).exports.at(-1)!.sha256,
    confirmedFilm.sha256,
  )

  await revokeEntitlement(ctx, group.account.cookie, group.workspaceId, 'cy')
  assert.equal((await refresh()).status, 403)
}
