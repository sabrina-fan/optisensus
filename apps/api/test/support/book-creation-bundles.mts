import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { BookStudioApiHarness } from './book-studio-http-setup.mts'
import { createTemplate } from './gallery-http-client.mts'
import { assertError } from './book-studio-http-assert.mts'
import { createSyntheticGroup, type SyntheticGroup } from './projects-http-flow.mts'
import { bundleItem, type bundleFixture } from './bundle-fixtures.mts'
import { flowAdminRequest } from './platform-admin-http.mts'
import { importStudioBook, requestStudio } from './book-studio-http-client.mts'
import { studioPdf } from './book-studio-fixture.mts'
import {
  batchCreation,
  batchOf,
  retryCreationBatch,
  createCreation,
  creationRunOf,
  type CreationRunView,
  createDraftWithAudio,
  fetchCreationCatalog,
  planCreation,
  creationResponseBody,
} from './book-studio-creation-http-support.mts'

function style(key: string, fields: Record<string, unknown> = {}) {
  const item = bundleItem(key)
  return {
    ...item,
    kind: 'cy-style',
    payload: {
      kind: 'style',
      library: 'opus',
      family: '漫画',
      note: '合成',
      attachments: { source: item.sources },
      ...fields,
    },
  }
}

async function publish(ctx: FlowContext, release: string) {
  const post = (action: string, body: Record<string, unknown>) =>
    flowAdminRequest(ctx, '/v1/admin/bundles/' + action, { method: 'POST', body })
  const preview = await post('preflight', { release })
  assert.equal(preview.status, 200, preview.text)
  const { digest, targetUserId } = preview.body as { digest: string; targetUserId: string | null }
  const result = await post('publish', { release, digest, targetUserId })
  assert.equal(result.status, 201, result.text)
}

const native = ['BOOK-LEDGER', 'BOOK-PRISM', 'BOOK-PAPER', 'BOOK-STRIDE']
function assertPool(plan: unknown, keys: string[]) {
  const { ranking } = plan as { ranking: { styleId: string }[] }
  assert.deepEqual(ranking.map((x) => x.styleId).sort(), [...keys, ...native].sort())
}

function sampleStyles() {
  const rows = Object.entries({ opus: 88, showreel: 43, studio: 32, hat9: 27, local: 15 })
  return rows.flatMap(([library, count]) =>
    Array.from({ length: count }, (_, i) => {
      const key = library.toUpperCase() + '-' + i
      return style(key, {
        library,
        ...(library === 'local' ? { attachments: { guide: bundleItem(key).sources } } : {}),
      })
    }),
  )
}

function excluded() {
  return [
    style('HUB', { library: 'hub', codexStyle: true }),
    style('FX', { kind: 'effect' }),
    style('EMPTY', { attachments: { source: [], guide: ['invalid'] } }),
    style('STY-01'),
    style('BOOK-LEDGER'),
    style('BLOCKED', { codexStyle: false }),
    style('DENIED', { authorization: { status: 'unauthorized', scope: '合成' } }),
    style('EXPIRED', {
      authorization: { status: 'authorized', scope: '合成', licenseId: 'old', expiresAt: '2020-01-01' },
    }),
    { ...style('PRIVATE'), visibility: 'personal' },
    { ...style('HOLD'), visibility: 'hold', reason: 'rights' },
    { ...style('OTHER'), kind: 'example' },
  ]
}

type Scene = { ctx: FlowContext; owner: SyntheticGroup; bookId: string; draftId: string }
async function checkPeer({ ctx, owner, bookId }: Scene, keys: string[]) {
  const peer = await createSyntheticGroup(ctx, 'style-peer', 'cy')
  const book = await importStudioBook(ctx, peer, studioPdf())
  const catalog = await fetchCreationCatalog(ctx, peer, book.id)
  assert.deepEqual(
    catalog.styles
      .filter((s) => !s.id.startsWith('STY-'))
      .map((s) => s.id)
      .sort(),
    [...native, ...keys].sort(),
  )
  const read = (cookie: string) =>
    requestStudio(ctx, peer, book.id, { method: 'GET', suffix: '/creation', cookie })
  assert.equal((await read(owner.account.cookie)).status, 403)
  assert.equal(
    (
      await requestStudio(ctx, owner, bookId, {
        method: 'GET',
        suffix: '/creation',
        cookie: peer.account.cookie,
      })
    ).status,
    403,
  )
  const revoked = await ctx.client.request('/v1/workspaces/' + peer.workspaceId + '/entitlements/cy', {
    method: 'DELETE',
    cookie: peer.account.cookie,
  })
  assert.equal(revoked.status, 200, revoked.text)
  assert.equal((await read(peer.account.cookie)).status, 403)
}

async function saveStyles({ ctx, owner }: Scene) {
  const response = await ctx.client.request(
    '/v1/workbench/workspaces/' + owner.workspaceId + '/workbenches/cy/bundles',
    { cookie: owner.account.cookie },
  )
  assert.equal(response.status, 200, response.text)
  const { items } = response.body as { items: { key: string; id: string }[] }
  assert.ok(items.some((i) => i.key === 'PRIVATE'))
  await createTemplate(ctx, owner, { bundleId: items.find((i) => i.key === 'OPUS-0')!.id })
  await createTemplate(ctx, owner, {
    name: '自建漫画',
    style: { name: '自建漫画', library: 'opus', kind: 'style', family: '漫画' },
    cover: { source: 'source', label: '合成封面' },
    authorization: { status: 'authorized', scope: '合成', licenseId: 'bnd_local-test' },
  })
}

async function checkPlans({ ctx, owner, bookId, draftId }: Scene, keys: string[]) {
  const { styles } = await fetchCreationCatalog(ctx, owner, bookId)
  const local = styles.find((s) => s.name === '自建漫画')
  assert.ok(local)
  assert.equal(styles.length, keys.length + native.length + 31)
  const plan = (body: Record<string, unknown>) => planCreation(ctx, owner, bookId, draftId, body)
  for (const mode of ['smart', 'random']) assertPool(creationResponseBody(await plan({ mode })).plan, keys)
  for (const styleIds of [[local.id], ['STY-01'], keys.slice(0, 30)]) {
    const selected = creationResponseBody(await plan({ mode: 'pick', styleIds })).plan as { styleId: string }
    assert.ok(styleIds.includes(selected.styleId))
  }
  for (const styleIds of [keys.slice(0, 31), ['PRIVATE'], ['HUB']]) {
    assertError(await plan({ mode: 'pick', styleIds }), 400, 'BOOK_CREATION_STYLE_INVALID')
  }
}

function mixedBatch(draftId: string) {
  return {
    batchId: 'bundle-modes',
    items: [
      { draftId, mode: 'smart' },
      { draftId, mode: 'random' },
      { draftId, mode: 'pick', styleIds: ['LOCAL-0'] },
    ],
  }
}

async function checkProduction({ ctx, owner, bookId, draftId }: Scene, keys: string[]) {
  const response = await createCreation(ctx, owner, bookId, draftId, { mode: 'pick', styleIds: ['OPUS-0'] })
  const single = creationRunOf(creationResponseBody(response))
  assert.equal(single.status, 'completed')
  assert.equal(single.styleId, 'OPUS-0')
  const batch = await batchCreation(ctx, owner, bookId, mixedBatch(draftId))
  const runs = creationResponseBody(batch).creations as CreationRunView[]
  assert.deepEqual(
    runs.map((r) => r.status),
    ['completed', 'completed', 'completed'],
  )
  assertPool(runs[0]!.plan, keys)
  assertPool(runs[1]!.plan, keys)
  assert.equal(runs[2]!.styleId, 'LOCAL-0')
}

async function checkWithdrawal(scene: Scene, release: string, harness: BookStudioApiHarness) {
  const { ctx, owner, bookId, draftId } = scene
  const pick = { mode: 'pick', styleIds: ['OPUS-1'] }
  const body = { batchId: 'bundle-retry', items: [{ draftId, ...pick }] }
  harness.platform.failNext('writeComplete')
  const failed = await batchCreation(ctx, owner, bookId, body)
  assert.equal(batchOf(creationResponseBody(failed)).items[0]!.status, 'failed')
  const result = await flowAdminRequest(ctx, '/v1/admin/bundles/' + release + '/withdraw', {
    method: 'POST',
    body: {},
  })
  assert.equal(result.status, 200, result.text)
  const catalog = await fetchCreationCatalog(ctx, owner, bookId)
  assert.equal(catalog.styles.length, 35)
  assert.ok(catalog.styles.some((s) => s.name === '自建漫画'))
  assertError(await planCreation(ctx, owner, bookId, draftId, pick), 400, 'BOOK_CREATION_STYLE_INVALID')
  assertError(
    await batchCreation(ctx, owner, bookId, { ...body, batchId: 'withdrawn' }),
    400,
    'BOOK_CREATION_STYLE_INVALID',
  )
  const retry = await retryCreationBatch(ctx, owner, bookId, body.batchId, { body: { items: [1] } })
  const item = batchOf(creationResponseBody(retry)).items[0]!
  assert.equal(item.status, 'failed')
  assert.equal(item.styleId, 'OPUS-1')
  assert.equal(item.attempts, 2)
  assert.equal(item.errorCode, 'BOOK_CREATION_STYLE_INVALID')
  assert.equal(item.exportId, null)
  const replay = await batchCreation(ctx, owner, bookId, mixedBatch(draftId))
  const original = batchOf(creationResponseBody(replay))
  assert.equal(original.items[2]!.styleId, 'LOCAL-0')
  assert.equal(original.items[2]!.attempts, 1)
  assert.equal(original.items[2]!.status, 'completed')
}

export async function verifyBookBundles(
  harness: BookStudioApiHarness,
  root: ReturnType<typeof bundleFixture>,
) {
  const { ctx } = harness
  const owner = await createSyntheticGroup(ctx, 'style-owner', 'cy')
  const book = await importStudioBook(ctx, owner, studioPdf())
  const draft = await createDraftWithAudio(ctx, owner, book.id)
  const scene = { ctx, owner, bookId: book.id, draftId: draft.id }
  const styles = sampleStyles()
  const keys = styles.map((x) => x.key)
  const release = root.release([...styles, ...excluded()], 1, owner.account.userId, 'cy')
  await publish(ctx, release)
  const catalog = await fetchCreationCatalog(ctx, owner, book.id)
  assert.equal(catalog.styles.filter((s) => keys.includes(s.id)).length, keys.length)
  await saveStyles(scene)
  await checkPeer(scene, keys)
  await checkPlans(scene, keys)
  await checkProduction(scene, keys)
  await checkWithdrawal(scene, release, harness)
  const second = root.release(
    [
      style('SHOT-1', {
        library: 'shotcraft',
        attachments: {},
        referenceAllowed: true,
        previewSource: 'official',
      }),
      style('LOCAL-MINI', { library: 'local', codexStyle: true }),
    ],
    2,
    undefined,
    'cy',
  )
  await publish(ctx, second)
  const small = await planCreation(ctx, owner, book.id, draft.id, { mode: 'random' })
  assertPool(creationResponseBody(small).plan, ['SHOT-1', 'LOCAL-MINI'])
}
