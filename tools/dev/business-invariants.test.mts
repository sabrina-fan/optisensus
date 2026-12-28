import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import {
  canManageWorkbench,
  canWriteRole,
  parseWorkbenchBody,
  parseWorkspaceSettingsBody,
} from '../../apps/api/src/access-policy.ts'
import { parseReserveBudgetBody } from '../../apps/api/src/jm/budget-policy.ts'

const roles = ['admin', 'member', 'viewer'] as const

test.each(roles)('PL-001 %s 只保留工作台角色写入与管理边界', (actor) => {
  expect(canWriteRole(actor)).toBe(actor !== 'viewer')
  expect(canManageWorkbench(actor)).toBe(actor === 'admin')
})

test('PL-001 四角色改为逐台授权后不再接受旧空间角色体', () => {
  expect(parseWorkspaceSettingsBody({ name: '空间' }).ok).toBe(true)
  expect(parseWorkbenchBody({ workbench: 'ic' }).ok).toBe(true)
})

test('PL-001 与 JM-009 拒绝客户端夹带身份、租户、用量和结算事实', async () => {
  const settings = { name: '成员空间' }
  const opening = { workbench: 'ic' }
  const reserve = { segmentIndex: 1, idempotencyKey: 'reserve-1' }
  expect(parseWorkspaceSettingsBody(settings).ok).toBe(true)
  expect(parseWorkbenchBody(opening).ok).toBe(true)
  expect(parseReserveBudgetBody(reserve).ok).toBe(true)
  const fields = [
    'actorId',
    'userId',
    'workspaceId',
    'ownerNamespace',
    'projectId',
    'tenantId',
    'clientId',
    'environment',
    'workbench',
    'namespace',
  ]
  await fc.assert(
    fc.property(fc.jsonValue(), (value) => {
      for (const field of fields) {
        const extra = { [field]: value }
        expect(parseWorkspaceSettingsBody({ ...settings, ...extra }), field).toEqual({
          ok: false,
          tampered: true,
        })
        if (field !== 'workbench')
          expect(parseWorkbenchBody({ ...opening, ...extra }), field).toEqual({
            ok: false,
            tampered: true,
          })
        expect(parseReserveBudgetBody({ ...reserve, ...extra }).ok, field).toBe(false)
      }
      for (const field of [
        'measuredFeeMicros',
        'confirmedNotCharged',
        'usageId',
        'settledAmount',
        'reservedAmount',
        'role',
      ]) {
        expect(parseReserveBudgetBody({ ...reserve, [field]: value }).ok, field).toBe(false)
      }
    }),
    { seed: 9009, numRuns: 50 },
  )
})
