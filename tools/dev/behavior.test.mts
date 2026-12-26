import { expect, test } from 'vitest'
import { complete, selectBehavior } from './behavior.mts'

test('每个非待定编号必须挂接实际套件，单段重做和重启恢复分别归属', () => {
  const files = selectBehavior()
  expect(new Set(files.values()).size).toBe(74)
  expect(files.get('apps/api/test/jm-011-remake-http.test.mts')).toBe('JM-012')
  expect(files.get('apps/api/test/jm-011-recovery-http.test.mts')).toBe('JM-011')
  expect(new Set(selectBehavior('CY').values()).size).toBe(16)
  expect([...selectBehavior('MP-010').values()]).toEqual(['MP-010'])
  for (const id of ['CY-017', 'IC-000', '../']) expect(() => selectBehavior(id)).toThrow('编号不存在或仍待定')
})

test('空套件、缺失结果、失败、取消、跳过和待办均不通过', () => {
  const ok = { passed: 2, tests: 2, skipped: 0, todo: 0, cancelled: 0, failed: 0 }
  expect(complete(ok)).toBe(true)
  expect(complete({ ...ok, passed: 0, tests: 0 })).toBe(false)
  expect(complete({ ...ok, passed: 1 })).toBe(false)
  for (const key of ['skipped', 'todo', 'cancelled', 'failed'])
    expect(complete({ ...ok, [key]: 1 })).toBe(false)
})
