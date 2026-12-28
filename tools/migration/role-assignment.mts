import assert from 'node:assert/strict'
import { grantPlatformAdmin } from '../../infrastructure/database/src/auth-admin-ops.mts'
import { AuthError } from '../../infrastructure/database/src/auth-errors.mts'
import { PLATFORM_ADMIN_ROLE } from '../../infrastructure/database/src/auth-types.mts'
import type { WorkbenchRole } from '../../apps/api/src/access-policy.ts'
import type { SampleRole } from './sample-role.mts'
import './adapter.mts'

const { assign, assignment } = await import('../../apps/api/src/access-roles.ts')
const { AccessError } = await import('../../apps/api/src/access-policy.ts')

const target = { id: 'target', name: '测试', email: 'target@example.test', role: 'user' }
const actor = { id: 'operator', name: '操作员', email: 'operator@example.test' }
export const scope = { workbench: 'ic', entitlementId: 'ent_ic', userId: target.id }

async function platformGrant(platform: boolean) {
  const operator = { ...actor, role: platform ? PLATFORM_ADMIN_ROLE : 'user' }
  const deps = {
    client: {
      $transaction: (run: (tx: unknown) => Promise<unknown>) => run({ $queryRaw: () => [] }),
      user: {
        findUnique: ({ where }: { where: { id?: string; email?: string } }) =>
          where.id === operator.id ? operator : where.email === target.email ? target : null,
        update: ({ data }: { data: object }) => ({ ...target, ...data }),
      },
    },
    context: { internalAdapter: { deleteUserSessions() {} } },
  } as unknown as Parameters<typeof grantPlatformAdmin>[0]
  try {
    const result = await grantPlatformAdmin(deps, { actorId: operator.id, email: target.email })
    assert.equal(result.user.role, PLATFORM_ADMIN_ROLE)
    return result.changed
  } catch (error) {
    if (error instanceof AuthError && error.code === 'PLATFORM_ADMIN_FORBIDDEN') return false
    throw error
  }
}

async function workbenchGrant(operator: WorkbenchRole | null, role: WorkbenchRole) {
  let saved: WorkbenchRole | undefined
  const tx = {
    entitlementFor: () => ({ id: scope.entitlementId }),
    membershipFor: (_: string, id: string) => ({
      userId: id,
      grants: { ent_ic: id === target.id ? 'member' : operator },
    }),
    setGrants: (_: string, id: string, grants: { ent_ic: WorkbenchRole }) => {
      assert.equal(id, target.id)
      saved = grants.ent_ic
    },
  } as unknown as Parameters<typeof assign>[0]
  const identity = { findUsersByIds: () => [target] } as unknown as Parameters<typeof assign>[4]
  try {
    await assign(
      tx,
      'ws',
      assignment({ ...scope, role }),
      { actorId: actor.id, platform: operator === null },
      identity,
    )
    assert.equal(saved, role)
    return true
  } catch (error) {
    if (!(error instanceof AccessError && error.code === 'ROLE_FORBIDDEN')) throw error
    assert.equal(saved, undefined)
    return false
  }
}

// PL-001 只对照四级任免职责。最高职责由单独的平台账号执行，无任何台内授权。
// 同时验证原所有者对应的台管理员不能任免平台管理员。
export async function grantMatrix(level: SampleRole) {
  const operator = level === 'owner' ? null : level
  const grants = await Promise.all(
    (['admin', 'member', 'viewer'] as const).map((role) => workbenchGrant(operator, role)),
  )
  return [await platformGrant(operator === null), ...grants]
}
