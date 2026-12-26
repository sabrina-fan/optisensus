import type { WorkspaceRole } from '../../../apps/api/src/access-policy.ts'
import { jsonObject, runAdapter } from '../adapter.mts'

const { AccessGuard } = await import('../../../apps/api/src/access-guard.ts')
const { AccessError, canAssignRole, canWriteRole, parseRoleBody } =
  await import('../../../apps/api/src/access-policy.ts')
const guard = new AccessGuard()
type Input = { role: WorkspaceRole } | { body: unknown }

await runAdapter((input: Input | { actor: WorkspaceRole }) => {
  if ('actor' in input)
    return (['owner', 'admin', 'member', 'viewer'] as const).map((target) =>
      canAssignRole(input.actor, target),
    )
  const denials: unknown[] = []
  const log = console.log
  // 守卫同步写结构化审计，分离标准输出上的对照协议。
  console.log = (line: string) => {
    const { action, reason, outcome } = jsonObject(line)
    denials.push({ action, reason, outcome })
  }
  try {
    if ('body' in input) {
      const role = guard.parseBody(parseRoleBody(input.body), 'update_member_role', {})
      return { role, denials }
    }
    const membership = { id: 'm1', workspaceId: 'w1', userId: 'u1', role: input.role }
    guard.requireManager(membership, 'invite_member', {})
    return { write: canWriteRole(input.role), manager: true, denials }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    const failure = { status: error.status, code: error.code, denials }
    if ('body' in input && error.code === 'INVALID_INPUT') return failure
    if ('role' in input && error.code === 'ROLE_FORBIDDEN') {
      return { ...failure, write: canWriteRole(input.role), manager: false }
    }
    throw error
  } finally {
    console.log = log
  }
})
