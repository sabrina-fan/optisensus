import { resolveRuntimeUrl, type ConnectedBusinessClient } from '@optisensus/database'
import { connectAccessStore, type AccessStore, type WorkspaceTransaction } from './access-store.js'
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

export function budgetAccountWriter(assets: ConnectedBusinessClient, assetsUrl: string) {
  const {
    OPTISENSUS_IDENTITY_DATABASE_URL: identity,
    OPTISENSUS_PROJECT_DATABASE_URL: project,
    OPTISENSUS_ASSETS_DATABASE_URL: runtimeAssets,
  } = process.env
  let pending: Promise<AccessStore> | undefined
  async function write(input: SetBudgetAccountInput) {
    // 独立账本调用只传入资产连接。业务服务必须具有完整的身份配置。
    if (!runtimeAssets && !identity && !project) return setBudgetAccount(assets, input)
    if (resolveRuntimeUrl('assets', runtimeAssets) !== assetsUrl) deny()
    pending ??= connectAccessStore(
      resolveRuntimeUrl('identity', identity),
      resolveRuntimeUrl('project', project),
    ).catch((error) => {
      pending = undefined
      throw error
    })
    const access = await pending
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
  return { write, disconnect: async () => (await pending)?.disconnect() }
}
