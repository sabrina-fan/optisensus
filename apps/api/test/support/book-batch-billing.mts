import { openingIdFor } from './permissions-http-flow.mts'
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { createSyntheticGroup, type SyntheticGroup } from './projects-http-flow.mts'
import { startBookStudioApiHarness, type BookStudioApiHarness } from './book-studio-http-setup.mts'
import { importStudioBook } from './book-studio-http-client.mts'
import { studioPdf } from './book-studio-fixture.mts'
import { confirmationOf } from './book-studio-creation-evidence-assert.mts'
import { assertError } from './book-studio-http-assert.mts'
import {
  batchCreation,
  batchOf,
  confirmCreation,
  creationResponseBody,
  createDraftWithAudio,
  getCreationBatch,
  seedFreeProfiles,
  type CreationRunView,
} from './book-studio-creation-http-support.mts'

type State = 'legacy' | 'pending' | 'confirmed'
type Summary = {
  accounts: {
    model: string
    unit: string
    availableAmountCny: unknown
    reservedAmount: number
    settledAmount: number
    settledAmountCny: unknown
  }[]
  reservations: {
    model: string
    status: string
    estimatedAmount: number
    estimatedAmountCny: unknown
    settledAmount: number
  }[]
  ledgerEntries: unknown[]
}
const cny = (amount: string) => ({ currency: 'CNY' as const, amount })
const model = 'synthetic-book-free'
const fee = 'provider_fee_micros'
const speech = 'synthetic-transcription-v1'
const priceVersion = 'cy-book-v1'

async function configure(harness: BookStudioApiHarness, group: SyntheticGroup, yuan: boolean) {
  const base = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/cy/usage'
  async function api(path: string, method: 'GET' | 'PUT' | 'POST', body?: Record<string, unknown>) {
    const res = await harness.ctx.client.request(base + path, {
      cookie: group.account.cookie,
      method,
      ...(body ? { body } : {}),
    })
    assert.equal(res.status, method === 'POST' ? 201 : 200, res.text)
    return res.body
  }
  function price(
    name: string,
    taskKind: string,
    operation: string,
    unit: string,
    amount: Record<string, unknown>,
  ) {
    return api('/pricing-rules', 'POST', {
      entitlementId: openingIdFor(group.namespace),
      model: name,
      taskKind,
      operation,
      terms: [{ unit, ...amount, multiplierNumerator: 1, multiplierDenominator: 1 }],
    })
  }
  const publish = (initial = false) =>
    price(
      model,
      'book_free',
      'book.free',
      fee,
      yuan
        ? { estimateAmountCny: cny(initial ? '2.4' : '3.2568') }
        : { estimateAmount: initial ? 2000 : 2400 },
    )
  const userId = group.account.userId
  await api('/budgets', 'PUT', {
    entitlementId: openingIdFor(group.namespace),
    userId,
    model,
    unit: fee,
    ...(yuan ? { limitAmountCny: cny('100') } : { limitAmount: 1000000 }),
  })
  await api('/budgets', 'PUT', {
    entitlementId: openingIdFor(group.namespace),
    userId,
    model: speech,
    unit: 'compute_ms',
    limitAmount: 100000,
  })
  await price(speech, 'speech', 'speech.transcribe', 'compute_ms', { estimateAmount: 100 })
  await publish(true)
  return { publish, summary: async () => (await api('/summary', 'GET')) as Summary }
}

async function scene(t: TestContext, state: State) {
  const yuan = state !== 'legacy'
  const harness = await startBookStudioApiHarness({
    apiEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' },
    ...(yuan
      ? {
          modelCost: {
            profileKey: 'free-default',
            priceVersion,
            estimatedCny: cny('3.256800'),
            calculatedCny: cny('3.250000'),
            chargedCny: state === 'confirmed' ? cny('3.100000') : null,
          },
        }
      : {}),
  })
  t.after(() => harness.stop())
  const { ctx } = harness
  const group = await createSyntheticGroup(ctx, 'batch' + state, 'cy')
  seedFreeProfiles(harness, group.namespace)
  const book = await importStudioBook(ctx, group, studioPdf())
  const ledger = await configure(harness, group, yuan)
  const draft = await createDraftWithAudio(ctx, group, book.id)
  async function prepare(batchId: string, initial = false) {
    const items = [{ draftId: draft.id, mode: 'free', brief: '合成晨间手写画面', profileKey: 'free-default' }]
    const body = creationResponseBody(await batchCreation(ctx, group, book.id, { batchId, items }))
    assert.equal(batchOf(body).status, 'awaiting-confirmation')
    const [run] = body.creations as CreationRunView[]
    assert.ok(run?.billing)
    const { billing, id } = run
    assert.equal(billing.status, 'priced')
    const [row] = billing.terms
    assert.equal(row?.unit, fee)
    if (initial) {
      assert.equal(row.estimateAmount, yuan ? 2400000 : 2000)
    } else {
      assert.equal(row.estimateAmount, yuan ? 3256800 : 2400)
      assert.deepEqual(row.estimateAmountCny, yuan ? cny('3.256800') : null)
      assert.match(billing.description, yuan ? /3\.256800/u : /币种待核实/u)
    }
    const confirmation = confirmationOf(run)
    return () => confirmCreation(ctx, group, book.id, id, confirmation)
  }
  return { harness, group, book, prepare, ...ledger }
}

function checkLedger(after: Summary, state: State) {
  const rows = after.reservations.filter((reservation) => reservation.model === model)
  assert.equal(rows.length, 1)
  const [reservation] = rows
  const account = after.accounts.find((row) => row.model === model)
  assert.ok(account && reservation)
  const expected = {
    legacy: { reserved: 0, settled: 23, settledCny: null, available: null },
    pending: { reserved: 3256800, settled: 0, settledCny: cny('0.000000'), available: cny('96.743200') },
    confirmed: { reserved: 0, settled: 3100000, settledCny: cny('3.100000'), available: cny('96.900000') },
  }[state]
  assert.equal(reservation.status, state === 'pending' ? 'reserved' : 'settled')
  assert.deepEqual(reservation.estimatedAmountCny, state === 'legacy' ? null : cny('3.256800'))
  assert.equal(reservation.estimatedAmount, state === 'legacy' ? 2400 : 3256800)
  assert.deepEqual(account.availableAmountCny, expected.available)
  assert.equal(account.reservedAmount, expected.reserved)
  assert.equal(account.settledAmount, expected.settled)
  assert.equal(reservation.settledAmount, expected.settled)
  assert.deepEqual(account.settledAmountCny, expected.settledCny)
  assert.ok(after.accounts.every((row) => row.unit !== 'compute_ms' || !('limitAmountCny' in row)))
}

export async function checkBatchBilling(t: TestContext, state: State) {
  const { harness, group, book, prepare, publish, summary } = await scene(t, state)
  const submits = () => harness.submissions.filter((s) => s.purpose === 'book.free')
  const quotes = () =>
    harness.simulator.requests.filter((request) => request.path === '/v1/models/cost/quote')
  const stale = await prepare('batch-stale', true)
  await publish()
  const before = await summary()
  assert.equal(before.reservations.filter((row) => row.model === model).length, 0)
  assertError(await stale(), 409, 'BOOK_CREATION_CONFIRMATION_INVALID')
  assert.deepEqual(await summary(), before)
  const revoked = await prepare('batch-revoke')
  harness.simulator.setAuthorization(group.namespace, 'free-default', 'revoked', null)
  assertError(await revoked(), 422, 'BOOK_CREATION_MODEL_UNAVAILABLE')
  assert.deepEqual(await summary(), before)
  assert.equal(quotes().length, 0)
  assert.equal(submits().length, 0)
  harness.simulator.setAuthorization(group.namespace, 'free-default', 'active', null)
  const confirm = await prepare('batch-valid')
  creationResponseBody(await confirm())
  const after = await summary()
  checkLedger(after, state)
  creationResponseBody(await confirm())
  assert.deepEqual(await summary(), after)
  assert.equal(submits().length, 1)
  const count = state === 'legacy' ? 0 : 1
  assert.equal(quotes().length, count)
  assert.equal(harness.simulator.requests.filter((request) => request.path.endsWith('/cost')).length, count)
  assert.equal(submits()[0]?.expectedPriceVersion, state === 'legacy' ? undefined : priceVersion)
  if (state !== 'legacy') {
    const submission = submits()[0]!
    const quote = quotes()[0]?.body as { idempotencyKey: string; profileKey: string; input: unknown }
    assert.equal(quote.idempotencyKey, submission.idempotencyKey)
    assert.equal(quote.profileKey, submission.profileKey)
    assert.deepEqual(quote.input, submission.input)
  }
  const batch = batchOf(
    creationResponseBody(await getCreationBatch(harness.ctx, group, book.id, 'batch-valid')),
  )
  assert.equal(batch.summary.completed, 1)
  assert.equal(batch.summary.enrolled, 1)
}
