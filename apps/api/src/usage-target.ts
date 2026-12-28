import type { ConnectedBusinessClient } from '@optisensus/database'
import type { AccessStore, WorkspaceTransaction } from './access-store.js'
import { forOpening } from './access-records.js'
import { TaskError } from './task-policy.js'
import { setBudgetAccount, type SetBudgetAccountInput } from './usage-store.js'

function deny(): never {
  throw new TaskError('TASK_ACTION_FORBIDDEN', '预算目标不可用')
}

async function requireTarget(tx: WorkspaceTransaction, input: SetBudgetAccountInput) {
  const { workspaceId, workbench, ownerNamespace, userId } = input
  const workspace = await tx.workspaceById(workspaceId)
  if (!workspace) deny()
  // 旧制保留历史预算管理语义。完成全量切换后仅移除此分支。
  if (!workspace.scopedRoles) return
  const opening = await tx.entitlementFor(workspaceId, workbench)
  if (!opening || opening.ownerNamespace !== ownerNamespace) deny()
  const member = await tx.membershipFor(workspaceId, userId)
  const role = member?.grants && forOpening(member, opening)?.role
  if (role !== 'admin' && role !== 'member') deny()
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
    const result = await access.runWorkspaceTransaction(input.workspaceId, async (tx) => {
      await requireTarget(tx, input)
      return assets.$transaction(async (ledger) => {
        const account = await setBudgetAccount(ledger, input)
        // 若账本等待期间外层事务已超时，不能再提交本次修改。
        await requireTarget(tx, input)
        return account
      })
    })
    return result.locked ? result.value : deny()
  }
}
