import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import {
  canAssignRole,
  canManageTargetRole,
  canManageWorkspace,
  canWriteRole,
  parseInvitationBody,
  parseRoleBody,
  type WorkspaceRole,
} from '../../apps/api/src/access-policy.ts'
import { parseReserveBudgetBody } from '../../apps/api/src/jm/budget-policy.ts'

const roles = ['owner', 'admin', 'member', 'viewer'] as const
const targets: Record<WorkspaceRole, readonly WorkspaceRole[]> = {
  owner: roles,
  admin: ['member', 'viewer'],
  member: [],
  viewer: [],
}

test.each(roles)('PL-001 %s 只能分配和管理授权范围内的角色', (actor) => {
  expect(canWriteRole(actor)).toBe(actor !== 'viewer')
  expect(canManageWorkspace(actor)).toBe(['owner', 'admin'].includes(actor))
  for (const target of roles) {
    const permitted = targets[actor].includes(target)
    expect(canAssignRole(actor, target), `分配 ${target}`).toBe(permitted)
    expect(canManageTargetRole(actor, target), `管理 ${target}`).toBe(permitted)
  }
})

test('PL-001 与 JM-009 拒绝客户端夹带身份、租户、用量和结算事实', async () => {
  const invite = { role: 'member', email: 'member@example.test' }
  const reserve = { segmentIndex: 1, idempotencyKey: 'reserve-1' }
  expect(parseInvitationBody(invite).ok).toBe(true)
  expect(parseRoleBody({ role: invite.role }).ok).toBe(true)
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
        expect(parseInvitationBody({ ...invite, ...extra }), field).toEqual({ ok: false, tampered: true })
        expect(parseRoleBody({ role: invite.role, ...extra }), field).toEqual({ ok: false, tampered: true })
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
