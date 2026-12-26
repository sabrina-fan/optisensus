import type { BusinessModels } from '@optisensus/database'
import type { TaskLeaseFence, TaskRecord, TaskScope } from './task-records.ts'
import { taskLeaseFenceWhere, taskScopeWhere } from './task-store-codec.ts'

export function renewalOps(tasks: Pick<BusinessModels['businessTask'], 'updateMany'>) {
  return {
    async claimRenewal(
      scope: TaskScope,
      task: TaskRecord,
      authorization: { expiresAt: Date; state: 'active' | 'expired' },
      now: Date,
      fence?: TaskLeaseFence,
    ): Promise<boolean> {
      if (task.executionId === null) return false
      // 活动执行的进度同步和领取租约都会推进版本。仅对同一执行的原授权做原子比较。
      const active = task.status === 'accepted' || task.status === 'running'
      const changed = await tasks.updateMany({
        where: {
          ...taskScopeWhere(scope),
          id: task.id,
          executionId: task.executionId,
          authorizationState: task.authorizationState,
          authorizationExpiresAt: task.authorizationExpiresAt,
          cancelRequested: false,
          terminalAt: null,
          ...(active && fence === undefined
            ? { status: { in: ['accepted', 'running'] } }
            : { version: task.version, status: task.status }),
          ...taskLeaseFenceWhere(fence),
        },
        data: {
          authorizationExpiresAt: authorization.expiresAt,
          authorizationState: authorization.state,
          updatedAt: now,
          version: { increment: 1 },
        },
      })
      return changed.count === 1
    },
  }
}
