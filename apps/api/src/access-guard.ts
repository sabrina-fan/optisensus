import { accessFail, canManageWorkbench, type ParsedValue, type WorkbenchRole } from './access-policy.js'
import { logStructured } from './observability-log.js'

type Fields = Readonly<Record<string, unknown>>
type Failure = { code: string; message: string; status?: number }

export class AccessGuard {
  log(event: string, fields: Fields): void {
    logStructured('info', event, fields)
  }

  deny(action: string, reason: string, fields: Fields, failure: Failure): never {
    this.log('access.decision', { outcome: 'denied', action, reason, ...fields })
    accessFail(failure.code, failure.message, failure.status ?? 403, reason)
  }

  parseBody<T>(parsed: ParsedValue<T>, action: string, fields: Fields): T {
    if (parsed.ok) return parsed.value
    const reason = parsed.tampered ? 'identity_tampering' : 'invalid_input'
    return this.deny(action, reason, fields, {
      code: 'INVALID_INPUT',
      message: '请求参数不合法',
      status: 400,
    })
  }

  requireManager(
    membership: { readonly userId: string; readonly role: WorkbenchRole },
    action: string,
    fields: Fields,
  ): void {
    if (!canManageWorkbench(membership.role)) {
      this.deny(
        action,
        'role_forbidden',
        { ...fields, userId: membership.userId, code: 'ROLE_FORBIDDEN' },
        { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' },
      )
    }
  }
}
