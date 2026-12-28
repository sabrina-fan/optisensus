import type { ConnectedBusinessClient } from '@optisensus/database'
import type { AccessStore } from './access-store.js'
import { forOpening } from './access-records.js'
import { TaskError } from './task-policy.js'
import { setBudgetAccount, type SetBudgetAccountInput } from './usage-store.js'

function deny(): never {
  throw new TaskError('TASK_ACTION_FORBIDDEN', '预算目标不可用')
}

async function requireAccess(access: AccessStore, input: SetBudgetAccountInput) {
  const { workspaceId, workbench, ownerNamespace, userId, actorUserId } = input
  const workspace = await access.workspaceById(workspaceId)
  if (!workspace) deny()
  // 旧制保留历史预算管理语义。完成全量切换后仅移除此分支。
  if (!workspace.scopedRoles) return
  const opening = await access.entitlementFor(workspaceId, workbench)
  if (!opening || opening.ownerNamespace !== ownerNamespace) deny()
  const member = await access.membershipFor(workspaceId, userId)
  const role = member?.grants && forOpening(member, opening)?.role
  if (role !== 'admin' && role !== 'member') deny()
  if (!actorUserId) deny()
  const actor = await access.membershipFor(workspaceId, actorUserId)
  const actorRole = actor?.grants && forOpening(actor, opening)?.role
  if (actorRole !== 'admin' && actorRole !== 'member') deny()
}

export function budgetAccountWriter(
  assets: ConnectedBusinessClient,
  openAccess?: () => Promise<AccessStore>,
) {
  return async (input: SetBudgetAccountInput) => {
    // 独立账本可直接调用，HTTP 服务由 TaskDatabaseService 注入同一权限仓储。
    if (!openAccess) return setBudgetAccount(assets, input)
    const access = await openAccess()
    // 与开通、撤权共用空间锁，持有至预算事务提交。不同角色连接不跨表授权。
    const result = await access.runWorkspaceTransaction(input.workspaceId, async () => {
      // 使用独立快照读取，避免等待空间锁时沿用撤权前的快照。
      await requireAccess(access, input)
      return assets.$transaction(async (ledger) => {
        const account = await setBudgetAccount(ledger, input)
        // 若账本等待期间外层事务已超时，不能再提交本次修改。
        await requireAccess(access, input)
        return account
      })
    })
    return result.locked ? result.value : deny()
  }
}
