import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { assertJmError } from './jm-http-flow.mts'
import { assertSubmitBlocked, modelsOf, narrationBase } from './jm-010-generation-api-checks.mts'
import {
  currentTask,
  GENERATION_PROFILE,
  refreshGeneration,
  replaceGeneration,
  submitGeneration,
  submitOperations,
  type GenerationBase,
} from './jm-010-generation-fixtures.mts'

async function assertNoLibraryGuard(env: ApiHttpTestEnvironment): Promise<void> {
  const noLibrary = await narrationBase(env, 'guard-nolib', { applyLibrary: false })
  await assertSubmitBlocked(noLibrary, 1, 'jmg-guard-nolib', 409, 'JM_MATERIAL_REQUIRED')
  assert.equal(submitOperations(noLibrary), 0)
}

async function assertAuthGuards(authBase: GenerationBase): Promise<void> {
  const simulator = authBase.models
  const namespace = authBase.group.namespace
  simulator.setAuthorization(namespace, GENERATION_PROFILE, 'revoked', null)
  await assertSubmitBlocked(authBase, 1, 'jmg-guard-revoked', 403, 'JM_AUTHORIZATION_REVOKED')
  assert.equal(submitOperations(authBase), 0)
  simulator.setAuthorization(
    namespace,
    GENERATION_PROFILE,
    'active',
    new Date(Date.now() - 60_000).toISOString(),
  )
  await assertSubmitBlocked(authBase, 1, 'jmg-guard-expired', 403, 'JM_AUTHORIZATION_EXPIRED')
  assert.equal(submitOperations(authBase), 0)
  simulator.setAuthorization(namespace, GENERATION_PROFILE, 'active', null)
  simulator.setProfileEnabled(namespace, GENERATION_PROFILE, false)
  await assertSubmitBlocked(authBase, 1, 'jmg-guard-disabled', 403, 'JM_MODEL_DISABLED')
  assert.equal(submitOperations(authBase), 0)
  simulator.setProfileEnabled(namespace, GENERATION_PROFILE, true)
}

async function assertStaleVersionGuard(authBase: GenerationBase): Promise<void> {
  const staleVersion = (await currentTask(authBase)).version - 1
  assertJmError(
    await submitGeneration(authBase, {
      segmentIndex: 1,
      expectedVersion: staleVersion,
      idempotencyKey: 'jmg-guard-stale',
    }),
    authBase.group,
    409,
    'JM_TASK_CONFLICT',
  )
  assert.equal(submitOperations(authBase), 0)
}

async function assertInvalidInputGuards(authBase: GenerationBase): Promise<void> {
  for (const bad of [
    { segmentIndex: 0, idempotencyKey: 'jmg-bad-zero' },
    { segmentIndex: 1.5, idempotencyKey: 'jmg-bad-float' },
    { segmentIndex: 1, idempotencyKey: 'bad key!' },
    { segmentIndex: 1, idempotencyKey: 'jmg-bad-extra', userId: 'user-other' },
    { segmentIndex: 1, idempotencyKey: 'jmg-bad-extra2', expectedVersion: 1, ownerNamespace: 'evil' },
  ]) {
    assertJmError(await submitGeneration(authBase, bad), authBase.group, 400, 'INVALID_JM_INPUT')
  }
  assertJmError(
    await submitGeneration(authBase, { idempotencyKey: 'jmg-bad-missing' }),
    authBase.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await submitGeneration(authBase, {
      segmentIndex: 9,
      expectedVersion: (await currentTask(authBase)).version,
      idempotencyKey: 'jmg-bad-range',
    }),
    authBase.group,
    422,
    'JM_SEGMENTS_INVALID',
  )
  assertJmError(
    await replaceGeneration(authBase, {
      segmentIndex: 1,
      expectedVersion: (await currentTask(authBase)).version,
      idempotencyKey: 'jmg-replace-no-active',
    }),
    authBase.group,
    409,
    'JM_GENERATION_CONFLICT',
  )
  assertJmError(
    await refreshGeneration(authBase, { attemptId: 'missing-attempt' }),
    authBase.group,
    404,
    'JM_GENERATION_NOT_FOUND',
  )
  assert.equal(submitOperations(authBase), 0)
}

async function assertConfigBudgetAndAccountGuards(env: ApiHttpTestEnvironment): Promise<void> {
  const configBase = await narrationBase(env, 'guard-config')
  modelsOf(env).publish(configBase.group.namespace, GENERATION_PROFILE, {
    displayName: '合成更新配置',
  })
  await assertSubmitBlocked(configBase, 1, 'jmg-guard-config', 409, 'JM_MODEL_CONFIG_CHANGED')
  assert.equal(submitOperations(configBase), 0)
  const tightBudget = await narrationBase(env, 'guard-budget', { budget: 1 })
  await assertSubmitBlocked(tightBudget, 1, 'jmg-guard-budget', 409, 'JM_TASK_BUDGET_EXCEEDED')
  assert.equal(submitOperations(tightBudget), 0)
  const noPricing = await narrationBase(env, 'guard-pricing', { pricing: false })
  await assertSubmitBlocked(noPricing, 1, 'jmg-guard-pricing', 409, 'JM_PRICING_RULE_MISSING')
  assert.equal(submitOperations(noPricing), 0)
  const noAccount = await narrationBase(env, 'guard-account', { account: 0 })
  await assertSubmitBlocked(noAccount, 1, 'jmg-guard-account', 409, 'JM_BUDGET_ACCOUNT_MISSING')
  assert.equal(submitOperations(noAccount), 0)
}

export async function runSubmitGuardScenario(env: ApiHttpTestEnvironment): Promise<void> {
  await assertNoLibraryGuard(env)
  const authBase = await narrationBase(env, 'guard-auth')
  await assertAuthGuards(authBase)
  await assertStaleVersionGuard(authBase)
  await assertInvalidInputGuards(authBase)
  await assertConfigBudgetAndAccountGuards(env)
}
