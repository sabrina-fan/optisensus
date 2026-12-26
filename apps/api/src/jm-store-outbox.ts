import { holdOutbox, requireLiveHold, withHoldLease, writeHoldInTransaction } from './hold-outbox.js'
import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import {
  dateValue,
  numberValue,
  optionalDate,
  optionalText,
  text,
  workbenchValue,
  type Row,
} from './jm-store-records.js'
import type { JmScope } from './jm-store-types.js'
import { mediaLease, mediaLeaseOwner } from './jm/task-media-lease.js'
import type { JmHoldOutboxRecord } from './jm/types.js'

function toJmHoldOutboxRecord(row: Row): JmHoldOutboxRecord {
  if (text(row, 'operation') !== 'release') throw new Error('JM 持有出箱操作损坏')
  const status = row.status
  if (status !== 'pending' && status !== 'done' && status !== 'dead') {
    throw new Error('JM 持有出箱状态损坏')
  }
  return {
    id: text(row, 'id'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: workbenchValue(row),
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    operation: 'release',
    status,
    attempts: numberValue(row, 'attempts'),
    maxAttempts: numberValue(row, 'maxAttempts') || 3,
    leaseOwner: optionalText(row, 'leaseOwner'),
    leaseToken: optionalText(row, 'leaseToken'),
    leaseExpiresAt: optionalDate(row, 'leaseExpiresAt'),
    nextAttemptAt: optionalDate(row, 'nextAttemptAt'),
    lastErrorCode: optionalText(row, 'lastErrorCode'),
    deadLetteredAt: optionalDate(row, 'deadLetteredAt'),
    createdAt: dateValue(row, 'createdAt'),
    updatedAt: dateValue(row, 'updatedAt'),
    completedAt: optionalDate(row, 'completedAt'),
  }
}

function scopeFields(scope: JmScope): JmScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

// 只串行化任务素材的预留和提交，外部调用依靠已提交的租约互斥。
export async function lockTaskMedia(tx: BusinessTransaction, taskId: string): Promise<void> {
  await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_task_media:${taskId}`})::bigint)::text)`
}

export function outboxStoreOperations(client: ConnectedBusinessClient) {
  const { pending, ...operations } = holdOutbox(
    client.jmHoldOutbox,
    (run) => client.$transaction((tx) => run(tx.jmHoldOutbox)),
    toJmHoldOutboxRecord,
  )
  return {
    ...operations,
    async reserveTaskMediaRelease(taskId: string, entry: JmHoldOutboxRecord) {
      return withHoldLease(
        () =>
          client.$transaction(async (tx) => {
            await lockTaskMedia(tx, taskId)
            const key = {
              ...scopeFields(entry),
              holderId: entry.holderId,
              platformVersionId: entry.platformVersionId,
            }
            const busy = await tx.jmHoldOutbox.findFirst({
              where: { ...key, id: { not: entry.id }, status: 'pending', leaseOwner: mediaLeaseOwner },
            })
            if (busy) return null
            // 同步快照必须仍可领取，Worker 必须仍有原令牌。换成独立令牌后旧心跳和 finally 均失效。
            const fence =
              entry.leaseOwner === null ? undefined : { owner: entry.leaseOwner, token: entry.leaseToken }
            const lease = mediaLease()
            const claimed = await writeHoldInTransaction(tx.jmHoldOutbox, { ...key, id: entry.id }, fence, {
              kind: 'transfer',
              now: new Date(),
              lease,
            })
            if (!claimed) return null
            const referenced = await tx.jmTaskMedia.findFirst({ where: { ...key, taskId } })
            requireLiveHold(lease.leaseExpiresAt)
            return { release: !referenced, owner: lease.leaseOwner, token: lease.leaseToken }
          }),
        null,
      )
    },
    pendingOutbox: (scope: JmScope) => pending({ ...scopeFields(scope) }),
  }
}

export async function insertReleaseOutbox(
  client: Pick<BusinessModels, 'jmHoldOutbox'>,
  input: {
    id: string
    scope: JmScope
    platformVersionId: string
    holderId: string
    lease?: ReturnType<typeof mediaLease>
    now: Date
  },
): Promise<void> {
  await client.jmHoldOutbox.create({
    data: {
      id: input.id,
      workspaceId: input.scope.workspaceId,
      ownerNamespace: input.scope.ownerNamespace,
      workbench: input.scope.workbench,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      ...input.lease,
      operation: 'release',
      status: 'pending',
      attempts: 0,
      createdAt: input.now,
      updatedAt: input.now,
      completedAt: null,
    },
  })
}
