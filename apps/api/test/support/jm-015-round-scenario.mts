import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createParkTask, restartTask } from './jm-015-flow.mts'
import {
  assertDraftBeforeRestart,
  assertDraftRoundIsolation,
  assertHistoryState,
  assertNewRoundTask,
  assertRestartErrors,
  assertRoundAccess,
  assertRoundIdempotency,
} from './jm-015-round-asserts.mts'
import { assertRoundDownloads, assertSecondRoundAndExport } from './jm-015-round-asserts-history.mts'
import {
  restartPayload,
  roundResponseOf,
  saveRoundOneDraft,
  setupHistoryTask,
} from './jm-015-round-support.mts'

export async function runRoundScenario(ctx: PermissionContext, env: ApiHttpTestEnvironment): Promise<void> {
  const setup = await setupHistoryTask(ctx, env)
  await saveRoundOneDraft(setup.base, setup.task.id)
  await assertRestartErrors(setup.base, setup.task)
  const restarted = roundResponseOf(
    await restartTask(setup.base, setup.task.id, restartPayload(setup.task, 'rk-round-1')),
  )
  assert.equal(restarted.unchanged, false)
  await assertNewRoundTask(setup, restarted.task)
  await assertHistoryState(setup, restarted)
  await assertRoundDownloads(setup, restarted.rounds)
  await assertRoundIdempotency(setup)
  await assertDraftRoundIsolation(setup)
  await assertRoundAccess(setup)
  await assertSecondRoundAndExport(setup)
  const other = await createParkTask(setup.base, { name: '草稿前置任务' })
  await assertDraftBeforeRestart(setup.base, other.id)
}
