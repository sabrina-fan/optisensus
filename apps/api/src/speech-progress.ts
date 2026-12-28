import { forOpening } from './access-records.js'
import type { AccessDatabaseService } from './access-database.service.js'
import { canWriteRole, isWorkbenchKind } from './access-policy.js'
import type { BudgetedCallScope, BudgetedCallService } from './budgeted-call.service.js'
import type { SpeechResult } from './budgeted-call-speech.js'
import { speechTerminal } from './platform-gateway-types.js'

type Caller = { readonly scope: BudgetedCallScope; readonly userId: string }

/** 仅工作流刷新可请求推进。先读原单，终态、取消中或撤权时只展示当前结果。 */
export async function mayAdvanceSpeech(
  access: AccessDatabaseService | undefined,
  budget: BudgetedCallService,
  { scope, userId }: Caller,
  view: SpeechResult,
): Promise<boolean> {
  if (!access || speechTerminal(view.status) || ('cancelRequested' in view && view.cancelRequested))
    return false
  // 已有模型调用只需查询原单。合成除外，音频归档仍需写权限。
  if (view.status !== 'synthesizing' && view.modelInvocationId !== null) return false
  if (!(await writableScope(access, { scope, userId }))) return false
  return budget.speechProgressFunded(scope, userId, view)
}

async function writableScope(access: AccessDatabaseService, { scope, userId }: Caller) {
  const { workspaceId, workbench, ownerNamespace, projectId } = scope
  if (!isWorkbenchKind(workbench)) return false
  const store = await access.store()
  const entitlement = await store.entitlementFor(workspaceId, workbench)
  const membership = forOpening(await store.membershipFor(workspaceId, userId), entitlement)
  if (!membership || !canWriteRole(membership.role)) return false
  if (entitlement?.ownerNamespace !== ownerNamespace) return false
  if (projectId && !(await store.projectFor(workspaceId, workbench, ownerNamespace, projectId))) return false
  return true
}
