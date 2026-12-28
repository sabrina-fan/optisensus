import './qa-jm-tour-cross.mts'
import './qa-jm-mixed-restart.mts'
import './qa-jm-mixed-terminal.mts'
import './qa-jm-mixed.mts'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { getCACertificates, setDefaultCACertificates } from 'node:tls'
import type { BudgetView } from '../../api/test/support/jm-009-http-fixtures.mts'
import type {
  GenerationAttemptView,
  GenerationResponse,
} from '../../api/test/support/jm-010-generation-types.mts'
import { startLocalStack, type LocalStack } from './support/qa-cy-local-stack.mts'
import { setup, digest } from './support/qa-jmbill-cross-http.mts'
import { speechReader } from './support/qa-speech-cross-http.mts'

type Fixture = Awaited<ReturnType<typeof setup>>
type Detail = {
  usageId: string
  subjectKind: string
  subjectId: string
  executionId: string | null
  state: string
  receipts: {
    providerRequestId: string | null
    meters: { unit: string; source: string; quantity: number | null }[]
  }[]
  totals: { unit: string; measured: number | null; unknownCount: number }[]
}
const unit = 'provider_fee_micros'

async function start(t: TestContext, fee: number | null, withTokens: boolean) {
  const runtimeRoot = process.env.OPTISENSUS_RUNTIME_ROOT
  assert.ok(runtimeRoot, '需指定 OPTISENSUS_RUNTIME_ROOT')
  const calls: Record<string, unknown>[] = []
  let output: Record<string, unknown> = {}
  const usage: Record<string, number> = withTokens ? { inputTokens: 4, outputTokens: 2, totalTokens: 6 } : {}
  if (fee !== null) usage.providerFeeMicros = fee
  const runId = 'jmqa' + randomBytes(8).toString('hex')
  t.diagnostic(runId)
  // 脚手架按批次追加同名的临时 CA，结束后恢复原信任链，避免下一批误用旧签发者。
  const trusted = getCACertificates('default')
  t.after(() => setDefaultCACertificates(trusted))
  const stack = await startLocalStack({
    runtimeRoot,
    runId,
    keepWorkspaceOnClose: false,
    video(body) {
      calls.push(body)
      return { output, usage }
    },
  })
  t.after(async () => {
    assert.equal((await stack.stop()).workspaceRemoved, true)
  })
  const fixture = await setup(stack, fee === null ? 'unknown' : 'measured')
  output = { kind: 'video', artifacts: [fixture.artifact] }
  return { stack, calls, fixture }
}

function checkRequest(body: Record<string, unknown>, fixture: Fixture, round: string, prompt: string) {
  // JM-006 原版逐字固定机位首段，沿用 jm-006-original-word.test.mts 的早晨、下午 UTF-8 指纹。
  const expected =
    Number.parseInt(digest(round).slice(6, 8), 16) % 2 === 0
      ? '5cc0c097fa2e208e7c3189fc9f2bd870b6d733e915a120554fcb501bd7fd1723'
      : '1eb2672a2bf87c74e6726d09ca355c3a3e447072720738de39522c5c2c8269cd'
  const parameters = body.parameters as Record<string, unknown>
  assert.equal(digest(prompt), expected)
  assert.ok(parameters.prompt === prompt, '回环供应商收到的完整提示词与生成记录不一致')
  assert.equal(parameters.durationSec, 8)
  const { generation } = body.input as {
    generation: {
      resolution: string
      aspectRatio: string
      references: { role: string; sample: { digest: string } }[]
    }
  }
  assert.equal(generation.resolution, '720p')
  assert.equal(generation.aspectRatio, '9:16')
  assert.deepEqual(
    generation.references.map((r) => [r.role, r.sample.digest]),
    [
      ['reference', fixture.person],
      ['audio_reference', fixture.voice],
    ],
  )
}

async function checkReceipt(
  stack: LocalStack,
  fixture: Fixture,
  invocationId: string,
  provider: string,
  fee: number | null,
) {
  const { namespace, userId } = fixture
  const invocation = await stack.platformInvocation(invocationId, namespace, userId)
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.providerRequestId, provider)
  const usageId = invocation.usageId
  assert.ok(typeof usageId === 'string' && usageId.length > 0)
  const read = speechReader(stack, namespace, userId)
  const detail = (await read('/v1/usage/' + encodeURIComponent(usageId) + '/detail', 200)) as Detail
  assert.equal(detail.usageId, usageId)
  assert.equal(detail.subjectKind, 'model_invocation')
  assert.equal(detail.subjectId, invocationId)
  assert.equal(detail.executionId, null)
  assert.equal(detail.state, fee === null ? 'unknown' : 'settled')
  assert.deepEqual(
    detail.receipts.map((r) => r.providerRequestId),
    [provider],
  )
  const meter = detail.receipts[0]?.meters.find((m) => m.unit === unit)
  assert.equal(meter?.source, fee === null ? 'unknown' : 'measured')
  assert.equal(meter?.quantity, fee)
  const total = detail.totals.find((m) => m.unit === unit)
  assert.equal(total?.measured, fee)
  assert.equal(total?.unknownCount, fee === null ? 1 : 0)
  return { usageId, executionId: detail.executionId, measured: total.measured, state: detail.state }
}

function checkBudget(
  budget: BudgetView,
  usageId: string,
  provider: string,
  fee: number | null,
  reviewReason: string | null,
) {
  assert.equal(budget.requests.length, 1)
  const [row] = budget.requests
  assert.ok(row)
  assert.equal(row.status, fee === null ? 'review_required' : 'settled')
  assert.equal(row.review_reason, reviewReason)
  assert.equal(row.usage_id, usageId)
  assert.equal(row.provider_request_id, provider)
  assert.equal(row.estimated_amount, 800)
  assert.equal(row.measured_quantity, fee)
  assert.equal(row.settled_amount, fee ?? 0)
  assert.equal(row.reserved_amount, fee === null ? 800 : 0)
  assert.equal(budget.account?.reserved_amount, row.reserved_amount)
  assert.equal(budget.account?.settled_amount, row.settled_amount)
  assert.equal(budget.actual_spent_total, row.settled_amount)
  assert.equal(budget.reconciliation.balanced, true)
  assert.deepEqual(
    budget.ledger_entries.filter((e) => e.kind === 'settle').map((e) => e.settled_delta),
    fee === null ? [] : [fee],
  )
}

async function reopen(
  fixture: Fixture,
  attempt: GenerationAttemptView,
  submit: (version: number) => Promise<GenerationResponse>,
) {
  const { request, path, task } = fixture
  const generation = path + '/generation'
  const refreshed = (await request(generation + '/refresh', {
    attemptId: attempt.attemptId,
  })) as GenerationResponse
  assert.equal(refreshed.attempt?.attemptId, attempt.attemptId)
  const reopened = await task()
  const replay = await submit(reopened.version)
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt?.invocationId, attempt.invocationId)
  const history = (await request(generation)) as GenerationResponse
  assert.deepEqual(
    history.generation.attempts.map((a) => [a.attemptId, a.status, a.versionId]),
    [[attempt.attemptId, 'succeeded', attempt.versionId]],
  )
}

async function exercise(t: TestContext, fee: number | null, withTokens = true) {
  const { stack, calls, fixture } = await start(t, fee, withTokens)
  const reviewReason =
    fee !== null ? null : withTokens ? 'measured_usage_missing:provider_fee_micros' : 'platform_usage_unknown'
  const { request, path, task, artifact } = fixture
  const generation = path + '/generation'
  const current = await task()
  const submit = (expectedVersion: number) =>
    request(generation + '/submit', {
      segmentIndex: 1,
      expectedVersion,
      idempotencyKey: 'qa-jm-bill',
    }) as Promise<GenerationResponse>
  const budget = async () => (await request(path + '/budget')).budget as BudgetView
  const { attempt } = await submit(current.version)
  assert.ok(attempt)
  assert.equal(attempt.status, 'succeeded', String(attempt.errorCode))
  assert.ok(attempt.invocationId)
  assert.ok(attempt.versionId)
  assert.equal(attempt.artifact?.digest, artifact.digest)
  assert.equal(attempt.artifact?.platformVersionId, artifact.platformVersionId)
  const provider = attempt.providerRequestId
  assert.ok(provider)
  assert.ok(provider.trim())
  assert.equal(stack.providerLogs[0]?.providerRequestId, provider)
  const initial = await budget()
  await reopen(fixture, attempt, submit)
  const final = await budget()
  assert.equal(calls.length, 1)
  const [body] = calls
  assert.ok(body)
  assert.equal(body.invocationId, attempt.invocationId)
  checkRequest(body, fixture, current.id + current.round_key, attempt.prompt)
  const receipt = await checkReceipt(stack, fixture, attempt.invocationId, provider, fee)
  const { usageId } = receipt
  const states = [initial, final].map((b) =>
    b.requests.map((r) => [r.status, r.review_reason, r.settled_amount, r.reserved_amount]),
  )
  t.diagnostic(
    JSON.stringify({
      provider,
      executionId: receipt.executionId,
      measured: receipt.measured,
      state: receipt.state,
      states,
    }),
  )
  checkBudget(initial, usageId, provider, fee, reviewReason)
  checkBudget(final, usageId, provider, fee, reviewReason)
  assert.ok(initial.requests[0]?.reservation_id)
  assert.equal(final.requests[0]?.reservation_id, initial.requests[0]?.reservation_id)
}

test('QA-JM MP-005/010 口播实测费用自动结算，查单重开与同键重放只扣一次', { timeout: 210000 }, async (t) =>
  exercise(t, 37),
)
test(
  'QA-JM MP-005/010 仅有 token 时记明缺少费用并保留预留待核，查单重开与同键重放不扣费',
  { timeout: 210000 },
  async (t) => exercise(t, null),
)

test('QA-JM MP-005/010 平台没有实测项时记录用量未知，两次查账仍未扣款', { timeout: 210000 }, async (t) =>
  exercise(t, null, false),
)
