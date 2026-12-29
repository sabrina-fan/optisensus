import { expect, test } from '@playwright/test'
import { sessionIdentity } from '../lib/workbench-session-identity.ts'

test('同名同邮箱的账号不能共用隔离键，同一账号更新资料后仍可识别', () => {
  const profile = { name: '合成用户', email: 'same@example.test' }
  const first = { ...profile, id: 'synthetic-owner' }
  const second = { ...profile, id: 'synthetic-viewer' }
  const identity = sessionIdentity(first)
  expect(identity).toEqual({ ...profile, accountKey: expect.any(String) })
  expect(identity.accountKey).not.toContain(first.id)
  expect(sessionIdentity(second).accountKey).not.toBe(identity.accountKey)
  expect(sessionIdentity({ ...first, name: '新姓名', email: 'new@example.test' }).accountKey).toBe(
    identity.accountKey,
  )
})
