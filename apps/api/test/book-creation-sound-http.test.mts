import { searchActions } from '../src/book-creation-cc0.ts'
import { revokeEntitlement } from './support/permissions-http-flow.mts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { finalizeStudioDraft, importStudioBook, snapshotStudio } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  createFreePricingRule,
  seedFreeProfiles,
  confirmCreation,
  creationRunOf,
  creationResponseBody,
  createCreation,
  createDraftWithAudio,
  creationBookOf,
  planCreation,
} from './support/book-studio-creation-http-support.mts'
import { confirmationOf, creationDraftOf } from './support/book-studio-creation-evidence-assert.mts'
import { bundleFixture, bundleItem } from './support/bundle-fixtures.mts'
import { flowAdminRequest } from './support/platform-admin-http.mts'
import { syntheticExternalAudio } from './support/sound-http-fixtures.mts'
import { assertError, verifyPlayableFilm } from './support/book-studio-http-assert.mts'
import { independentDecodeAudio, diffRmsBetween } from './support/sound-http-media.mts'

test('图书首片三档、审核音效冻结、禁用检索、失权后不得重复签发缓存片', { timeout: 210000 }, async (t) => {
  const files = bundleFixture()
  t.after(files.close)
  const h = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUNDLE_ROOT: files.root } })
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'soundbook', 'cy')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const base = { mode: 'pick', styleIds: ['STY-02'] }
  const plan = (fields: Record<string, unknown>) =>
    planCreation(ctx, group, book.id, draft.id, { ...base, ...fields })
  const valid = await plan({ soundProfile: 'soft', soundOnline: false })
  assert.equal(valid.status, 200)
  for (const body of [
    { soundProfile: 'LOUD' },
    { soundOnline: true },
    { soundProfile: 'off', soundOnline: true },
    { soundProfile: 'soft', soundOnline: 'https://invalid.test' },
  ])
    assertError(await plan(body), 400, 'INVALID_BOOK_INPUT')
  const { post, release } = await publishEffects(ctx, files)
  const run = async (soundProfile: string, soundOnline = false) => {
    const response = await createCreation(ctx, group, book.id, draft.id, {
      ...base,
      soundProfile,
      soundOnline,
    })
    assert.equal(response.status, 200)
    const film = creationDraftOf(creationBookOf(response), draft.id).exports.at(-1)!
    const evidence = soundOf(film)
    assert.equal(evidence.profile, soundProfile)
    assert.equal(evidence.externalSounds.length, soundProfile === 'off' ? 0 : 1)
    assert.equal(evidence.search, soundOnline ? 'unavailable' : 'disabled')
    return { film, pcm: independentDecodeAudio(await verifyPlayableFilm(film, draft.revision, 1)) }
  }
  const off = await run('off')
  const natural = await run('natural')
  const soft = await run('soft', true)
  assert.ok(diffRmsBetween(natural.pcm, off.pcm, 57600, 62400) > 0.001)
  assert.ok(diffRmsBetween(natural.pcm, soft.pcm, 172800, 177600) > 0.001)
  const finalize = () => finalizeStudioDraft(ctx, group, book.id, draft.id)
  const cached = creationDraftOf(creationBookOf(await finalize()), draft.id).exports.at(-1)!
  assert.equal(cached.sha256, soft.film.sha256)
  assert.deepEqual(soundOf(cached), soundOf(soft.film))
  assert.equal((await post(release + '/withdraw', {})).status, 200)
  assertError(await finalize(), 409, 'BOOK_CREATION_SOURCE_UNAVAILABLE')
  const saved = creationDraftOf(creationBookOf(await snapshotStudio(ctx, group, book.id)), draft.id)
  assert.equal(saved.exports.length, 4)
  assert.equal(saved.exports[0]!.sha256, off.film.sha256)
})

test('自由创作按确认的关闭档混音，重放不补投', { timeout: 150000 }, async (t) => {
  const h = await startBookStudioApiHarness()
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'freesounds', 'cy')
  seedFreeProfiles(h, group.namespace)
  await createFreePricingRule(ctx, group)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const created = await createCreation(ctx, group, book.id, draft.id, {
    mode: 'free',
    profileKey: 'free-default',
    brief: '手写批注，辅助摄影取景器',
    soundProfile: 'off',
  })
  const run = creationRunOf(creationResponseBody(created))
  const confirm = () => confirmCreation(ctx, group, book.id, run.id, confirmationOf(run))
  const result = await confirm()
  assert.equal(result.status, 200)
  const film = creationDraftOf(creationBookOf(result), draft.id).exports.at(-1)!
  assert.equal(soundOf(film).profile, 'off')
  assert.equal((await confirm()).status, 200)
  assert.equal(h.submissions.filter((r) => r.purpose === 'book.free').length, 1)
})

function soundOf(film: object) {
  assert.ok('creationSound' in film && film.creationSound && typeof film.creationSound === 'object')
  const evidence = film.creationSound as Record<string, unknown>
  assert.ok(Array.isArray(evidence.externalSounds))
  return {
    profile: evidence.profile,
    search: evidence.search,
    externalSounds: evidence.externalSounds as unknown[],
  }
}

async function publishEffects(
  ctx: Parameters<typeof flowAdminRequest>[0],
  files: ReturnType<typeof bundleFixture>,
  version = 1,
  targetUserId?: string,
) {
  const media = files.asset(syntheticExternalAudio(), 'audio', 'shared', 'audio/wav')
  const item = (key: string, slug: string, license = 'CC0-1.0', visibility = 'shared') => ({
    ...bundleItem('library.tap-' + key + '.wav', [media], visibility),
    kind: 'cy-sound',
    payload: {
      kind: 'tap',
      role: 'effect',
      license,
      author: 'QA',
      source: 'https://opengameart.org/content/' + slug,
    },
  })
  const release = files.release(
    [
      item('000000000000000', 'qa-mouse', 'CC0-1.0', 'personal'),
      item('000000000000001', 'qa-mouse', 'CC-BY-4.0'),
      item('123456789abcdef', 'test-tap'),
      item('223456789abcdef', 'qa-mouse'),
    ],
    version,
    targetUserId,
    'cy',
  )
  const post = (action: string, body: Record<string, unknown>) =>
    flowAdminRequest(ctx, '/v1/admin/bundles/' + action, { method: 'POST', body })
  const pre = await post('preflight', { release })
  assert.equal(pre.status, 200)
  const { digest } = pre.body as { digest: string }
  assert.equal((await post('publish', { release, digest, targetUserId: targetUserId ?? null })).status, 201)
  return { post, release, media }
}

test('CC0 离线替身仅优选在架共享同类，批次重放、换版、摘要与撤权', { timeout: 150000 }, async (t) => {
  const files = bundleFixture()
  t.after(files.close)
  const h = await startBookStudioApiHarness({
    apiEnv: { OPTISENSUS_BUNDLE_ROOT: files.root, OPTISENSUS_CY_CC0_SEARCH: 'fixture' },
  })
  t.after(() => h.stop())
  const { ctx } = h
  const group = await createSyntheticGroup(ctx, 'cc0batch', 'cy')
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const { media } = await publishEffects(ctx, files, 1, group.account.userId)
  const batch = (online: boolean) =>
    batchCreation(ctx, group, book.id, {
      batchId: 'frozen-audio',
      enroll: false,
      items: [
        {
          draftId: draft.id,
          mode: 'pick',
          styleIds: ['STY-02'],
          soundProfile: 'natural',
          soundOnline: online,
        },
      ],
    })
  const first = batchOf(creationResponseBody(await batch(true))).items[0]!
  assert.equal(first.status, 'completed')
  const read = async () =>
    creationDraftOf(creationBookOf(await snapshotStudio(ctx, group, book.id)), draft.id)
  const film = (await read()).exports[0]!
  const evidence = soundOf(film)
  assert.equal(evidence.search, 'fixture')
  assert.equal(evidence.externalSounds.length, 1)
  assert.partialDeepStrictEqual(evidence.externalSounds[0], {
    fileName: 'library.tap-223456789abcdef.wav',
    sha256: media.sha256,
    license: 'CC0-1.0',
  })
  const finalize = () => finalizeStudioDraft(ctx, group, book.id, draft.id)
  writeFileSync(join(files.root, 'objects', media.sha256), Buffer.alloc(media.bytes))
  assertError(await finalize(), 409, 'BOOK_CREATION_SOURCE_UNAVAILABLE')
  await publishEffects(ctx, files, 2, group.account.userId)
  assertError(await finalize(), 409, 'BOOK_CREATION_SOURCE_UNAVAILABLE')
  assert.equal(batchOf(creationResponseBody(await batch(true))).items[0]?.exportId, first.exportId)
  assertError(await batch(false), 409, 'BOOK_CREATION_BATCH_CONFLICT')
  assert.equal((await read()).exports.length, 1)
  assert.equal(h.submissions.filter((r) => r.purpose === 'book.free').length, 0)
  await revokeEntitlement(ctx, group.account.cookie, group.workspaceId, 'cy')
  assert.equal((await finalize()).status, 403)
  assert.equal((await batch(true)).status, 403)
})

test('CC0 搜索边界只交固定动作词，停用不查，拒绝站外或含参数的命中', async () => {
  const observed: string[][] = []
  const cues = [
    { kind: 'tap', label: '合成书稿' },
    { kind: 'swipe', source: 'local' },
    { kind: 'tap', label: '未公开书名' },
  ] as const
  const lookup = async (words: readonly string[]) => {
    observed.push([...words])
    return [
      'https://opengameart.org/content/ok',
      'https://invalid.test/content/extra',
      'https://opengameart.org/content/ok?x=y',
    ]
  }
  assert.equal((await searchActions(false, cues, lookup)).search, 'disabled')
  assert.equal((await searchActions(true, [], lookup)).search, 'disabled')
  assert.deepEqual(observed, [])
  assert.deepEqual(
    [...(await searchActions(true, cues, lookup)).hits],
    ['https://opengameart.org/content/ok'],
  )
  assert.deepEqual(observed, [['mouse', 'swish']])
})
