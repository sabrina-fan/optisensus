import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  budgetOf,
  putTaskBudget,
  reserveBudget,
  releaseBudget,
  reverseBudget,
} from './support/jm-009-http-fixtures.mts'
import {
  generationResponseOf,
  invocationSubmitBodies,
  currentTask,
  generationOf,
  getGeneration,
  readBudget,
  submitOperations,
  type GenerationBase,
} from './support/jm-010-generation-fixtures.mts'
import {
  previewOf,
  previewRemake,
  remakeGeneration,
  setLegacyTaskSpent,
  type RemakePreviewView,
} from './support/jm-011-recovery-fixtures.mts'
import { createManualTask, sha256Hex } from './support/jm-011-remake-support.mts'
import { LINE } from './support/jm-013-segment-review-fixtures.mts'
import { uploadClip } from './support/jm-014-composition-fixtures.mts'
import { syntheticClip } from './support/jm-014-composition-media.mts'
import { assertJmError } from './support/jm-http-flow.mts'

let env: ApiHttpTestEnvironment
let original: Buffer
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'JM-012 重做预算',
    media: true,
    models: true,
  })
  original = syntheticClip({ color: 'red', seconds: 4 })
})
after(async () => env?.stop())

async function completed(label: string, budget: number, spent?: number) {
  const { base, segmentBase } = await createManualTask(env, label, {
    budget,
    segments: [{ text: LINE, duration: 4 }],
  })
  await uploadClip(segmentBase, 0, original, '首段.mp4')
  // 旧任务可能含未关联平台请求的既有支出。只补这项历史输入，不制造平台实耗。
  if (spent !== undefined) await setLegacyTaskSpent(env, base.task.id, spent)
  return base
}

function confirm(base: GenerationBase, preview: RemakePreviewView, idempotencyKey: string) {
  return remakeGeneration(base, {
    segmentIndex: 1,
    expectedVersion: preview.taskVersion,
    previewSignature: preview.previewSignature,
    idempotencyKey,
  })
}

test('JM-012 已有成片且仅旧支出导致额度不足，预览与确认均不占额、不发单', async () => {
  const base = await completed('remake-carry', 440, 100)
  const task = await currentTask(base)
  assert.equal(task.spent, 100)
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.currentVersion?.sha256, sha256Hex(original))
  assert.ok(preview.plan)
  const { committedAmount, additionalEstimatedAmount, remainingBefore, remainingAfter, shortfall } =
    preview.cost
  assert.deepEqual(
    {
      committedAmount,
      additionalEstimatedAmount,
      remainingBefore,
      remainingAfter,
      shortfall,
      eligible: preview.eligible,
      blockers: preview.blockers.map((b) => b.code),
    },
    {
      committedAmount: 100,
      additionalEstimatedAmount: 400,
      remainingBefore: 340,
      remainingAfter: -60,
      shortfall: 60,
      eligible: false,
      blockers: ['JM_TASK_BUDGET_EXCEEDED'],
    },
  )
  assert.equal(preview.cost.accountShortfall, 0)
  assert.equal(invocationSubmitBodies(base).length, 0)
  assertJmError(
    await confirm(base, preview, 'remake-carry-blocked'),
    base.group,
    409,
    'JM_TASK_BUDGET_EXCEEDED',
  )
  assert.deepEqual(generationOf(await getGeneration(base)).attempts, [])
  const budget = await readBudget(base)
  assert.deepEqual(budget.requests, [])
  assert.deepEqual(budget.ledger_entries, [])
  assert.equal((await currentTask(base)).version, task.version)
  assert.equal(submitOperations(base), 0)
})

test('JM-012 小数旧支出向上取整核额，补足一微元可重做，拒单只释放本次预留并保留原片', async () => {
  const base = await completed('remake-fraction', 500, 100.25)
  const before = previewOf(await previewRemake(base, 1))
  assert.equal(before.cost.committedAmount, 101)
  assert.equal(before.cost.remainingBefore, 399)
  assert.equal(before.cost.shortfall, 1)
  assert.equal(before.eligible, false)
  assert.ok(before.currentVersion)
  const api = { ...base, simulator: base.models }
  budgetOf(await putTaskBudget(api, base.task.id, { expectedVersion: before.taskVersion, budget: 501 }))
  const ready = previewOf(await previewRemake(base, 1))
  assert.notEqual(ready.previewSignature, before.previewSignature)
  assert.equal(ready.eligible, true)
  assert.deepEqual(ready.blockers, [])
  assert.equal(ready.cost.remainingAfter, 0)
  assert.equal(ready.cost.shortfall, 0)
  assert.equal(ready.cost.accountAvailableBefore, 5_000_000)
  assert.deepEqual(ready.currentVersion, before.currentVersion)
  assert.deepEqual((await readBudget(base)).requests, [])
  assert.equal(invocationSubmitBodies(base).length, 0)
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_REJECTED')
  assertJmError(await confirm(base, ready, 'fraction-rejected'), base.group, 502, 'MODEL_PROVIDER_REJECTED')
  const after = previewOf(await previewRemake(base, 1))
  assert.deepEqual(after.currentVersion, before.currentVersion)
  assert.equal(after.nextVersionNumber, 2)
  assert.equal(after.cost.committedAmount, 101)
  assert.equal((await currentTask(base)).spent, 100.25)
  const budget = await readBudget(base)
  assert.deepEqual(
    budget.ledger_entries.map((entry) => entry.kind),
    ['reserve', 'release'],
  )
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(submitOperations(base), 1)
})

test('JM-012 同轮旧支出与预留、实耗、冲正净额分别只计一次', async () => {
  const base = await completed('remake-net', 800, 100)
  const api = { ...base, simulator: base.models }
  const key = 'remake-hold'
  budgetOf(await reserveBudget(api, base.task.id, { segmentIndex: 1, idempotencyKey: key }))
  const held = previewOf(await previewRemake(base, 1))
  assert.equal(held.cost.committedAmount, 500)
  assert.equal(held.cost.remainingBefore, 300)
  assert.equal(held.cost.shortfall, 100)
  assert.equal(held.eligible, false)
  budgetOf(
    await releaseBudget(api, base.task.id, key, { kind: 'cancelled', reason: 'cancelled_before_submit' }),
  )
  const ready = previewOf(await previewRemake(base, 1))
  assert.equal(ready.cost.committedAmount, 100)
  assert.equal(ready.eligible, true)
  const result = generationResponseOf(await confirm(base, ready, 'remake-net-success'))
  assert.equal(result.attempt?.status, 'succeeded')
  assert.equal(result.attempt?.versionNumber, 2)
  const settled = previewOf(await previewRemake(base, 1))
  assert.equal(settled.cost.committedAmount, 180)
  assert.equal(settled.cost.remainingAfter, 220)
  const request = (await readBudget(base)).requests.find((entry) => entry.status === 'settled')
  assert.ok(request)
  assert.equal(request.settled_amount, 80)
  const refund = budgetOf(
    await reverseBudget(api, base.task.id, request.idempotency_key, {
      amount: 35,
      reason: 'synthetic_refund',
      idempotencyKey: 'remake-refund',
    }),
  )
  assert.equal(refund.actual_spent_total, 45)
  const net = previewOf(await previewRemake(base, 1))
  assert.equal(net.cost.committedAmount, 145)
  assert.equal(net.cost.remainingBefore, 655)
  assert.equal(net.cost.remainingAfter, 255)
  assert.equal(net.cost.accountAvailableBefore, 4_999_955)
  assert.equal(submitOperations(base), 1)
})

test('JM-012 未传旧支出时整段报价等于上限，预览不执行', async () => {
  const base = await completed('remake-default', 400)
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.eligible, true)
  assert.equal(preview.cost.committedAmount, 0)
  assert.equal(preview.cost.remainingAfter, 0)
  assert.deepEqual((await readBudget(base)).ledger_entries, [])
  assert.equal(invocationSubmitBodies(base).length, 0)
})
