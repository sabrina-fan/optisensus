import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { assertJmError, assertJmSafe, jmSend, jmTaskPath } from './jm-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { apiContext, narrationBase } from './jm-010-generation-api-checks.mts'
import {
  assertNoGenerationLeak,
  currentTask,
  generationPath,
  refreshGeneration,
  stopGeneration,
  submitOperations,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'

async function assertCrossProjectIsolation(env: ApiHttpTestEnvironment, base: GenerationBase): Promise<void> {
  const ctx = apiContext(env)
  const otherProject = await createNamedProject(ctx, base.group, '隔离另一项目')
  const otherPath = `${jmTaskPath(base.group, otherProject.id)}/${base.task.id}/generation`
  assertJmError(await jmSend(base.ctx, base.group, 'GET', otherPath), base.group, 404, 'JM_TASK_NOT_FOUND')
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', `${otherPath}/submit`, {
      segmentIndex: 1,
      expectedVersion: (await currentTask(base)).version,
      idempotencyKey: 'jmg-cross-project',
    }),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assert.equal(submitOperations(base), 0)
}

async function assertCrossWorkspaceIsolation(
  env: ApiHttpTestEnvironment,
  base: GenerationBase,
): Promise<void> {
  const ctx = apiContext(env)
  const otherGroup = await createSyntheticGroup(ctx, 'jm010-other-space', 'jm')
  const crossResponse = await ctx.client.request(generationPath(base), {
    method: 'GET',
    cookie: otherGroup.account.cookie,
  })
  assertJmSafe(crossResponse, otherGroup)
  assertNoGenerationLeak(crossResponse)
  assert.ok(crossResponse.status >= 400, `跨工作空间必须拒绝: ${crossResponse.status}`)
  assert.ok(!crossResponse.text.includes(base.task.id))
  const crossSubmit = await ctx.client.request(generationPath(base, '/submit'), {
    method: 'POST',
    cookie: otherGroup.account.cookie,
    body: {
      segmentIndex: 1,
      expectedVersion: (await currentTask(base)).version,
      idempotencyKey: 'jmg-cross-space',
    },
  })
  assertJmSafe(crossSubmit, otherGroup)
  assertNoGenerationLeak(crossSubmit)
  assert.ok(crossSubmit.status >= 400, `跨工作空间提交必须拒绝: ${crossSubmit.status}`)
  assert.equal(submitOperations(base), 0)
}

async function assertUnknownTaskAndTamperedInputs(base: GenerationBase): Promise<void> {
  const unknownTaskPath = `${jmTaskPath(base.group, base.project.id)}/jm_missing_task/generation`
  assertJmError(
    await jmSend(base.ctx, base.group, 'GET', unknownTaskPath),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await jmSend(base.ctx, base.group, 'POST', `${unknownTaskPath}/submit`, {
      segmentIndex: 1,
      idempotencyKey: 'jmg-unknown-task',
    }),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  assertJmError(
    await stopGeneration(base, { reason: 'x', unexpected: true }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await refreshGeneration(base, { attemptId: 'not-there' }),
    base.group,
    404,
    'JM_GENERATION_NOT_FOUND',
  )
  assert.equal(submitOperations(base), 0)
}

export async function runIsolationScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const base = await narrationBase(env, 'isolation')
  await assertCrossProjectIsolation(env, base)
  await assertCrossWorkspaceIsolation(env, base)
  await assertUnknownTaskAndTamperedInputs(base)
}
