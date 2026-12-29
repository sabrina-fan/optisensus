import type { ConnectedBusinessClient } from '@optisensus/database'
import type { AccessStore } from './access-store.js'
import type { WorkbenchRole } from './access-policy.js'
import { forOpening } from './access-records.js'
import { TaskError } from './task-policy.js'
import {
  setBudgetAccount,
  type UsageAdminWrite,
  type UsageWriteScope,
  type SetBudgetAccountInput,
} from './usage-store.js'

function deny(): never {
  throw new TaskError('TASK_ACTION_FORBIDDEN', '预算目标不可用')
}

async function requireOpening(access: AccessStore, input: UsageWriteScope) {
  const workspace = await access.workspaceById(input.workspaceId)
  if (!workspace) deny()
  const opening = await access.entitlementFor(input.workspaceId, input.workbench)
  if (!opening || opening.ownerNamespace !== input.ownerNamespace) deny()
  if (input.entitlementId !== opening.id) deny()
  return opening
}

type Opening = Awaited<ReturnType<typeof requireOpening>>

async function requireRole(
  access: AccessStore,
  workspaceId: string,
  opening: Opening,
  userId: string,
  roles: readonly WorkbenchRole[],
) {
  const member = await access.membershipFor(workspaceId, userId)
  const role = forOpening(member, opening)?.role
  if (!role || !roles.includes(role)) deny()
}

async function requireUsageAdmin(access: AccessStore, input: UsageWriteScope) {
  const opening = await requireOpening(access, input)
  if (!input.actorUserId) deny()
  await requireRole(access, input.workspaceId, opening, input.actorUserId, ['admin'])
  if (input.projectId !== undefined) {
    const project = await access.projectFor(
      input.workspaceId,
      opening.workbench,
      opening.ownerNamespace,
      input.projectId,
    )
    if (!project) deny()
  }
  return opening
}

async function requireAccess(access: AccessStore, input: SetBudgetAccountInput) {
  const opening = await requireUsageAdmin(access, input)
  await requireRole(access, input.workspaceId, opening, input.userId, ['admin', 'member'])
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

function signal<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

// 先排队取得版本锁或预留行锁，此时撤权仍可提交。权限与账本使用独立角色，
// 空间事务必须等账本提交后才可释放，不能在账本回调中提前结束空间事务。
export function usageAdminWriter(
  assets: ConnectedBusinessClient,
  openAccess?: () => Promise<AccessStore>,
): UsageAdminWrite {
  return async (input, lock, write) => {
    if (!openAccess)
      return assets.$transaction(async (tx) => {
        await lock(tx)
        return write(tx)
      })
    const access = await openAccess()
    await requireUsageAdmin(access, input)
    const ready = signal<void>()
    const authorized = signal<boolean>()
    const ledger = assets.$transaction(async (tx) => {
      await lock(tx)
      ready.resolve()
      if (!(await authorized.promise)) deny()
      const value = await write(tx)
      await requireUsageAdmin(access, input)
      return value
    })
    try {
      await Promise.race([ready.promise, ledger])
      const result = await access.runWorkspaceTransaction(input.workspaceId, async () => {
        await requireUsageAdmin(access, input)
        authorized.resolve(true)
        return ledger
      })
      return result.locked ? result.value : deny()
    } finally {
      // 空间消失、撤权或取锁失败时，唤醒等待中的账本事务并等待回滚。
      authorized.resolve(false)
      await ledger.catch(() => undefined)
    }
  }
}
