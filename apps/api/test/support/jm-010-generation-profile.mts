import assert from 'node:assert/strict'
import { connectGeneratedClient } from '@optisensus/database'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { narrationBase, requestsOf, tourBase } from './jm-010-generation-api-checks.mts'
import {
  currentTask,
  generationOf,
  getGeneration,
  invocationSubmitBodies,
  NARRATION_SEGMENTS,
  RATE_480,
  readBudget,
  submitGeneration,
  submitOperations,
} from './jm-010-generation-fixtures.mts'
import { assertJmError, jmSend, jmTaskPath } from './jm-http-flow.mts'

type RawJmTaskDb = {
  jmTask: {
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>
  }
  $disconnect(): Promise<void>
}

async function writeTaskModelParameters(
  env: ApiHttpTestEnvironment,
  taskId: string,
  modelParameters: Record<string, unknown>,
): Promise<void> {
  const jmUrl = env.space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL
  assert.ok(jmUrl, '测试环境缺少 JM 数据库连接')
  const client = (await connectGeneratedClient('business', jmUrl)) as unknown as RawJmTaskDb
  try {
    await client.jmTask.update({ where: { id: taskId }, data: { modelParameters } })
  } finally {
    await client.$disconnect().catch(() => undefined)
  }
}

async function assertNarrationBoundary(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'profile-boundary', {
    segments: NARRATION_SEGMENTS.slice(0, 2),
  })
  const before = await currentTask(base)
  await writeTaskModelParameters(env, base.task.id, {
    prompt: '合成覆盖提示',
    durationSec: 5,
    resolution: '1080p',
  })
  const budget = await readBudget(base)
  assert.deepEqual(
    budget.rows.map((row) => [row.profile.resolution, row.profile.mode]),
    [
      ['1080p', 'standard'],
      ['480p', 'draft'],
    ],
  )
  assert.equal(budget.rows[1]?.pricing_status, 'configured')
  assert.equal(budget.rows[1]?.estimated_amount, RATE_480 * 6)
  const afterRead = await currentTask(base)
  assert.equal(afterRead.version, before.version)
  assert.equal(afterRead.spent, before.spent)
  assert.equal(generationOf(await getGeneration(base)).attempts.length, 0)

  const reservePath = `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/budget/reserve`
  const reserved = await jmSend(base.ctx, base.group, 'POST', reservePath, {
    segmentIndex: 2,
    idempotencyKey: 'jmg-profile-boundary-reserve',
    expectedVersion: afterRead.version,
  })
  assert.equal(reserved.status, 200, `预算预留失败: ${reserved.text}`)
  const reservedBudget = await readBudget(base)
  const request = requestsOf(reservedBudget, 2)[0]!
  assert.equal(request.resolution, '480p')
  assert.equal(request.mode, 'draft')
  assert.equal(request.estimated_amount, RATE_480 * 6)
  assert.equal(request.status, 'reserved')
  assert.equal(reservedBudget.reconciliation.balanced, true)
  const afterReserve = await currentTask(base)
  assert.equal(afterReserve.version, afterRead.version + 1)
  assert.equal(afterReserve.spent, afterRead.spent + RATE_480 * 6)
  const budgetBeforeSubmit = await readBudget(base)
  assertJmError(
    await submitGeneration(base, {
      segmentIndex: 2,
      expectedVersion: afterReserve.version,
      idempotencyKey: 'jmg-profile-boundary-submit',
    }),
    base.group,
    400,
    'JM_MODEL_PARAMETERS_INVALID',
  )
  const afterReject = await currentTask(base)
  assert.equal(afterReject.version, afterReserve.version)
  assert.deepEqual(await readBudget(base), budgetBeforeSubmit)
  assert.equal(generationOf(await getGeneration(base)).attempts.length, 0)
  assert.equal(submitOperations(base), 0)
  assert.equal(invocationSubmitBodies(base).length, 0)
}

async function assertTourBoundary(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await tourBase(env, 'profile-boundary-tour')
  const before = await currentTask(base)
  await writeTaskModelParameters(env, base.task.id, {
    prompt: '合成带看覆盖',
    durationSec: 24,
    ratio: '720p',
  })
  const budget = await readBudget(base)
  assert.deepEqual(
    budget.rows.map((row) => [row.profile.resolution, row.profile.mode]),
    budget.rows.map(() => ['480p', 'draft']),
  )
  assert.ok(budget.rows.every((row) => row.pricing_status === 'configured'))
  assert.ok(budget.rows.every((row) => row.estimated_amount === RATE_480 * row.duration))
  const afterBudget = await currentTask(base)
  assert.equal(afterBudget.version, before.version)
  assertJmError(
    await submitGeneration(base, {
      segmentIndex: 1,
      expectedVersion: afterBudget.version,
      idempotencyKey: 'jmg-profile-boundary-tour-submit',
    }),
    base.group,
    400,
    'JM_MODEL_PARAMETERS_INVALID',
  )
  const afterReject = await currentTask(base)
  assert.equal(afterReject.version, afterBudget.version)
  assert.equal(generationOf(await getGeneration(base)).attempts.length, 0)
  assert.equal(submitOperations(base), 0)
  assert.equal(invocationSubmitBodies(base).length, 0)
  assert.equal(requestsOf(await readBudget(base), 1).length, 0)
}

export async function runProfileBoundaryScenario(env: ApiHttpTestEnvironment): Promise<void> {
  await assertNarrationBoundary(env)
  await assertTourBoundary(env)
}
