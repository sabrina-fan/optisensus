import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

function source(path: string): string {
  return readFileSync(path, 'utf8')
}

test('JM 预算写入在单个事务连接内完成，不维护第二账本', () => {
  const store = source('apps/api/src/jm-store-budget.ts')
  expect(store).toMatch(/client\.\$transaction\(async \(transaction\) =>/u)
  expect(store).toMatch(/pg_advisory_xact_lock/u)
  expect(store).toMatch(/transaction\.jmTask\.findFirst/u)
  expect(store).toMatch(/transaction\.jmTask\.updateMany/u)
  expect(store).not.toMatch(
    /budgetReservation\.(?:create|update|delete)|ledgerEntry\.(?:create|update|delete)/u,
  )
  expect(store).not.toMatch(/budgetRequests\s*:|\bspent\s*:/u)
  const taskStore = source('apps/api/src/task-store.ts')
  expect(taskStore).toMatch(/jmBudgetMethods/u)
  const jmBudget = source('apps/api/src/task-store-jm-budget.ts')
  expect(jmBudget).toMatch(/client\.\$transaction\(async \(transaction\) =>[\s\S]*jmBudgetTransaction/u)
  expect(jmBudget).toMatch(/function jmBudgetTransaction\(\s*transaction: BusinessTransaction/u)
  for (const call of [
    'findActiveJmPricingRules(transaction',
    'reserveJmBudgetInTransaction(transaction',
    'settleBudgetInTransaction(transaction',
    'releaseBudgetInScope(transaction',
    'reverseReservationInTransaction(transaction',
    'markBudgetReview(transaction',
    'updateJmReservationMetadata(transaction',
    'hydrateTasks(transaction',
  ]) {
    expect(jmBudget, call).toContain(call)
  }
  for (const path of ['apps/api/src/jm/budget.ops.ts', 'apps/api/src/jm/budget-settle.ops.ts']) {
    const ops = source(path)
    expect(ops, path).not.toMatch(/saveBudgetState|budgetOps\(/u)
    expect(ops, path).not.toMatch(/\.catch\(\s*\(\)\s*=>\s*undefined\s*\)/u)
    expect(ops, path).toMatch(/withJmBudgetLock/u)
    expect(ops, path).toMatch(/tx\.updateReservationMetadata/u)
  }
  expect(source('apps/api/src/jm/budget.ops.ts')).toMatch(/tx\.reserveJmBudget/u)
  const settleOps = source('apps/api/src/jm/budget-settle.ops.ts')
  for (const method of ['settleTaskBudget', 'releaseTaskBudget', 'markBudgetReview', 'reverseReservation']) {
    expect(settleOps, method).toContain(`tx.${method}`)
  }
  const ledger = source('apps/api/src/jm-budget-ledger.ts')
  for (const method of [
    'findActiveJmPricingRules',
    'reserveJmBudgetInTransaction',
    'updateJmReservationMetadata',
  ]) {
    expect(ledger, method).toContain(method)
  }
  expect(ledger).not.toMatch(/connectGeneratedClient|new PrismaClient/u)
  const hydrate = source('apps/api/src/jm-budget-hydrate.ts')
  expect(hydrate).toMatch(/budgetReservation\.findMany/u)
  expect(hydrate).toMatch(/ledgerEntry\.findMany/u)
  expect(hydrate).toMatch(/deriveTaskBudget/u)
})

test('预算异常处理不吞错，待核对与失败可观测', () => {
  for (const path of [
    'apps/api/src/budgeted-call.service.ts',
    'apps/api/src/budget-reference-binding.ts',
    'apps/api/src/model-gateway-budget.ts',
    'apps/api/src/model-gateway.service.ts',
    'apps/api/src/speech-gateway.service.ts',
    'apps/api/src/platform-gateway.service.ts',
  ]) {
    expect(source(path), path).not.toMatch(/\.catch\(\s*\(\)\s*=>\s*undefined\s*\)/u)
  }
  const binding = source('apps/api/src/budget-reference-binding.ts')
  expect(binding).toMatch(/logStructured\('error', 'budget.review_mark_failed'[\s\S]*?throw error/u)
  expect(binding).toMatch(/logStructured\('error', 'budget.reference_bind_failed'[\s\S]*?throw error/u)
  const budgetedCall = source('apps/api/src/budgeted-call.service.ts')
  expect(budgetedCall).toContain("from './budget-reference-binding.js'")
  expect(budgetedCall).toContain('return markReview(await this.store(), handle, reason, reference, now)')
  expect(budgetedCall).toContain('return bindReference(await this.store(), handle, reference, now)')
  expect(budgetedCall).toMatch(/return reconcileStream\(stream, reconcileCompleted, settleError\)/u)
  expect(source('apps/api/src/budgeted-call-reconcile.ts')).toMatch(
    /export function reconcileStream[\s\S]*finally\s*\{[\s\S]*stream_interrupted/u,
  )
  expect(source('apps/api/src/model-gateway-budget.ts')).toContain('budget.call_error_reconcile_failed')
  expect(source('apps/api/src/speech-gateway.service.ts')).toContain('budget.speech_error_reconcile_failed')
  expect(source('apps/api/src/platform-gateway.service.ts')).toContain('budget.call_error_reconcile_failed')
})

test('预算策略在作用域已有账户时按用户、模型、单位严格校验账户', () => {
  const lifecycle = source('apps/api/src/budget-lifecycle.ts')
  expect(lifecycle).toMatch(/const existingAccount = await client\.budgetAccount\.findFirst/u)
  expect(lifecycle).toMatch(/if \(existingAccount === null\)[\s\S]*unconfiguredBudgetAllowed\(\)/u)
  const query = /client\.budgetAccount\.findMany\(\{\s*where: \{([\s\S]*?)\n    \},/u.exec(lifecycle)
  expect(query?.[1]?.replaceAll(/\s/gu, '')).toBe(
    'workspaceId,ownerNamespace,workbench,userId:input.userId,model:rule.model,unit:{in:rule.terms.map((term)=>term.unit)},',
  )
  // A partial set of accounts must fail before creating a reservation for any unit.
  expect(lifecycle).toMatch(
    /return rule\.terms\.map\(\(term\) => \{\s*const account = accounts\.get\(term\.unit\)\s*if \(!account\) throw new TaskError\('BUDGET_ACCOUNT_MISSING'/u,
  )
  expect(lifecycle).toMatch(
    /const terms = await reservationAccounts\(client, input, rule\)[\s\S]*await reserveTerm\(client, input, rule, term, account\.id\)/u,
  )
})
