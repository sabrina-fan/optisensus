import { jsonObject, runAdapter } from '../adapter.mts'
import type { WorkspaceRole } from '../../../apps/api/src/access-policy.ts'
import { parseAdminUsersPayload } from '../../../apps/web/lib/admin-console-model.ts'
const { AccessGuard } = await import('../../../apps/api/src/access-guard.ts')
const { AccessError, parseWorkspaceSettingsBody } = await import('../../../apps/api/src/access-policy.ts')
type Input = { role: WorkspaceRole; body: unknown } | { payload: unknown }

await runAdapter((input: Input) => {
  if ('payload' in input) return parseAdminUsersPayload(input.payload)
  const guard = new AccessGuard()
  const action = 'admin.settings.update'
  const fields = { userId: 'account', workspaceId: 'studio' }
  const denials: unknown[] = []
  const log = console.log
  try {
    console.log = (line: string) => {
      const { event, outcome, reason, action: loggedAction } = jsonObject(line)
      if (event !== 'access.decision') throw new Error('意外日志事件')
      denials.push({ outcome, reason, action: loggedAction })
    }
    guard.requireManager({ ...fields, id: 'membership', role: input.role }, action, fields)
    const value = guard.parseBody(parseWorkspaceSettingsBody(input.body), action, fields)
    return { value, denials }
  } catch (error) {
    if (error instanceof AccessError && ['ROLE_FORBIDDEN', 'INVALID_INPUT'].includes(error.code))
      return { status: error.status, denials }
    throw error
  } finally {
    console.log = log
  }
})
