import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './support/permissions-http-flow.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { fetchCreationCatalog, pairBatch } from './support/book-studio-creation-http-support.mts'

let harness: BookStudioApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startBookStudioApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

function cyGroup(label: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, 'cy')
}

type PairingView = {
  maxItems: number
  rows: {
    audioId: string
    audioName: string
    script: {
      status: string
      source: string
      fileId: string | null
      fileName: string | null
      candidates: { id: string; name: string }[]
    }
    insert: {
      status: string
      source: string
      fileId: string | null
      candidates: { id: string; name: string }[]
    }
  }[]
  rejected: { kind: string; id: string; reason: string }[]
  unused: { scripts: { id: string }[]; inserts: { id: string }[] }
  counts: {
    accepted: number
    rejected: number
    scriptsPaired: number
    insertsPaired: number
    maxItems: number
  }
}

function pairingOf(response: Awaited<ReturnType<typeof pairBatch>>): PairingView {
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status: string; bookId: string; pairing: PairingView }
  assert.equal(body.status, 'ok')
  assert.equal(body.pairing.maxItems, 30)
  return body.pairing
}

async function verifyAutoMatrix(group: SyntheticGroup, bookId: string): Promise<void> {
  const response = await pairBatch(ctx, group, bookId, {
    audios: [
      { id: 'a1', name: '甲01.wav' },
      { id: 'a2', name: '乙002.wav' },
      { id: 'a3', name: '丙01.wav' },
      { id: 'a1', name: '甲01.wav' },
    ],
    scripts: [
      { id: 's1', name: '甲01.txt' },
      { id: 's2', name: '乙2.md' },
      { id: 's3', name: '丙1.txt' },
      { id: 's4', name: '丁001.txt' },
    ],
    inserts: [
      { id: 'i1', name: '甲01.png' },
      { id: 'i2', name: '乙2.jpg' },
      { id: 'i3', name: '丙1.webp' },
    ],
  })
  const pairing = pairingOf(response)
  assert.deepEqual(
    pairing.rows.map((row) => row.audioId),
    ['a1', 'a2', 'a3'],
  )
  assert.equal(pairing.rows[0]!.script.fileId, 's1')
  assert.equal(pairing.rows[0]!.insert.fileId, 'i1')
  assert.equal(pairing.rows[1]!.script.fileId, 's2')
  assert.equal(pairing.rows[1]!.insert.fileId, 'i2')
  assert.equal(pairing.rows[2]!.script.status, 'ambiguous')
  assert.deepEqual(
    pairing.rows[2]!.script.candidates.map((entry) => entry.id),
    ['s1', 's3', 's4'],
  )
  assert.deepEqual(
    pairing.rows[2]!.insert.candidates.map((entry) => entry.id),
    ['i1', 'i3'],
  )
  assert.deepEqual(
    pairing.rejected.map((entry) => [entry.id, entry.reason]),
    [['a1', 'duplicate']],
  )
  assert.deepEqual(
    pairing.unused.inserts.map((entry) => entry.id),
    ['i3'],
  )
  assert.equal(pairing.counts.accepted, 3)
  assert.equal(pairing.counts.rejected, 1)
}

async function verifyExplicitChoices(group: SyntheticGroup, bookId: string): Promise<void> {
  const explicit = pairingOf(
    await pairBatch(ctx, group, bookId, {
      audios: [
        { id: 'a1', name: '丙01.wav' },
        { id: 'a2', name: '甲01.wav' },
      ],
      scripts: [
        { id: 's1', name: '丙1.txt' },
        { id: 's2', name: '丁001.txt' },
        { id: 's3', name: '甲01.txt' },
      ],
      inserts: [{ id: 'i1', name: '甲01.png' }],
      choices: [
        { audioId: 'a1', scriptId: 's2', insertId: null },
        { audioId: 'a2', scriptId: null, insertId: 'i1' },
      ],
    }),
  )
  assert.equal(explicit.rows[0]!.script.source, 'explicit')
  assert.equal(explicit.rows[0]!.script.fileId, 's2')
  assert.equal(explicit.rows[0]!.insert.status, 'none')
  assert.equal(explicit.rows[1]!.script.status, 'none')
  assert.equal(explicit.rows[1]!.insert.fileId, 'i1')
  assert.deepEqual(
    explicit.unused.scripts.map((entry) => entry.id),
    ['s1', 's3'],
  )
}

async function verifyDedupedExplicit(group: SyntheticGroup, bookId: string): Promise<void> {
  const deduped = pairingOf(
    await pairBatch(ctx, group, bookId, {
      audios: [
        { id: 'a1', name: '01-晨间.wav' },
        { id: 'a1', name: '01-晨间.wav' },
      ],
      scripts: [{ id: 's1', name: '1.txt' }],
      choices: [{ audioId: 'a1', scriptId: 's1' }],
    }),
  )
  assert.equal(deduped.rows[0]!.script.source, 'explicit')
  assert.equal(deduped.rows[0]!.script.fileId, 's1')
  assert.deepEqual(
    deduped.rejected.map((entry) => [entry.id, entry.reason]),
    [['a1', 'duplicate']],
  )
}

async function verifyLimit(group: SyntheticGroup, bookId: string): Promise<void> {
  const many = Array.from({ length: 31 }, (_, index) => ({
    id: `m${index + 1}`,
    name: `批量${String(index + 1).padStart(2, '0')}.wav`,
  }))
  const capped = pairingOf(await pairBatch(ctx, group, bookId, { audios: many }))
  assert.equal(capped.rows.length, 30)
  assert.deepEqual(
    capped.rejected.map((entry) => [entry.id, entry.reason]),
    [['m31', 'limit']],
  )
}

async function verifyPairingMatrix(group: SyntheticGroup, bookId: string): Promise<void> {
  await verifyAutoMatrix(group, bookId)
  await verifyExplicitChoices(group, bookId)
  await verifyDedupedExplicit(group, bookId)
  await verifyLimit(group, bookId)
}

async function verifyAccessAndInvalid(group: SyntheticGroup, bookId: string): Promise<void> {
  assertError(await pairBatch(ctx, group, bookId, { audios: [] }), 400, 'INVALID_BOOK_INPUT')
  assertError(
    await pairBatch(ctx, group, bookId, { audios: [{ id: 'a1', name: '甲01.wav' }], extra: 1 }),
    400,
    'INVALID_BOOK_INPUT',
  )
  assertError(
    await pairBatch(ctx, group, bookId, {
      audios: [{ id: 'a1', name: '甲01.wav' }],
      scripts: [{ id: 's1', name: '甲01.txt' }],
      choices: [{ audioId: 'a1', scriptId: 'missing' }],
    }),
    400,
    'INVALID_BOOK_INPUT',
  )
  assertError(
    await pairBatch(ctx, group, bookId, {
      audios: [{ id: 'a1', name: '甲01.wav' }],
      choices: [{ audioId: 'unknown', scriptId: null }],
    }),
    400,
    'INVALID_BOOK_INPUT',
  )
  const other = await cyGroup('pair-other')
  assertError(
    await pairBatch(ctx, other, bookId, { audios: [{ id: 'a1', name: '甲01.wav' }] }),
    404,
    'BOOK_NOT_FOUND',
  )
  assertError(
    await pairBatch(ctx, group, 'not-a-book', { audios: [{ id: 'a1', name: '甲01.wav' }] }),
    404,
    'BOOK_NOT_FOUND',
  )

  const email = 'cy015-viewer@example.test'
  const viewer = await createActiveAccount(ctx, email, 'CY-015 只读成员')
  const invitationId = await inviteMember(ctx, group.account.cookie, group.workspaceId, email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewed = await pairBatch(
    ctx,
    group,
    bookId,
    { audios: [{ id: 'a1', name: '甲01.wav' }] },
    viewer.cookie,
  )
  assert.equal(pairingOf(viewed).rows.length, 1)
}

test(
  'CY-015 批量配对 HTTP：同名优先、前导零唯一编号、歧义选择、去重与 30 条上限',
  { timeout: 120000 },
  async () => {
    const group = await cyGroup('pair')
    const book = await importStudioBook(ctx, group, studioPdf())
    const before = await fetchCreationCatalog(ctx, group, book.id)
    await verifyPairingMatrix(group, book.id)
    const afterCatalog = await fetchCreationCatalog(ctx, group, book.id)
    assert.equal(afterCatalog.runs.length, before.runs.length)
    await verifyAccessAndInvalid(group, book.id)
  },
)
