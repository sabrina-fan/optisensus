import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EditApprovalError, resumePlanFor } from '../src/edit-approval/index.ts'

function expectCode(run: () => unknown, code: string): void {
  assert.throws(
    run,
    (error: unknown) => error instanceof EditApprovalError && error.code === code,
    `预期 ${code}`,
  )
}

test('暂停目标阶段不得早于当前阶段', () => {
  expectCode(() => resumePlanFor('sample', 'screenshots'), 'EDIT_APPROVAL_TARGET_INVALID')
  expectCode(() => resumePlanFor('final', 'sample'), 'EDIT_APPROVAL_TARGET_INVALID')
  expectCode(() => resumePlanFor('final', 'screenshots'), 'EDIT_APPROVAL_TARGET_INVALID')
})

test('恢复计划只包含尚未完成的阶段步骤', () => {
  assert.deepEqual(resumePlanFor('screenshots', 'sample'), ['screenshots'])
  assert.deepEqual(resumePlanFor('screenshots', 'final'), ['screenshots', 'sample'])
  assert.deepEqual(resumePlanFor('sample', 'final'), ['sample'])
  assert.deepEqual(resumePlanFor('screenshots', 'screenshots'), [])
  assert.deepEqual(resumePlanFor('sample', 'sample'), [])
  assert.deepEqual(resumePlanFor('final', 'final'), [])
})
