import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { text } from './jm-store-recycle-shared.js'
import type { JmFinishTaskPurgeInput } from './jm-store-recycle-types.js'
import type { JmProjectScope } from './jm-store-types.js'

// JM-008 同用户、项目、来源及裁切可以跨任务命中一条缓存。软删除任务也可能恢复。
export async function wardrobeOwners(client: BusinessModels, taskId: string, scope: JmProjectScope) {
  const records = await client.jmWardrobeExtraction.findMany({
    where: { taskId, ...scope },
    select: { id: true, holderId: true, platformVersionId: true, sourceSha256: true },
  })
  return Promise.all(
    records.map(async (row) => {
      const id = text(row.id)
      const versionId = text(row.platformVersionId)
      if (!id || !versionId || row.holderId !== `jm-wardrobe:${id}`) throw new Error('JM 上衣持有者不匹配')
      const dependency = {
        extraction_id: id,
        platform_version_id: versionId,
        source_sha256: row.sourceSha256,
      }
      const other = await client.jmTask.findFirst({
        where: {
          ...scope,
          id: { not: taskId },
          segments: { array_contains: [{ reference_dependencies: { first_segment_wardrobe: dependency } }] },
        },
        select: { id: true },
        orderBy: { id: 'asc' },
      })
      return { id, hold: { versionId, holderId: row.holderId }, nextTaskId: other ? text(other.id) : null }
    }),
  )
}

export async function finishWardrobes(transaction: BusinessTransaction, input: JmFinishTaskPurgeInput) {
  // 同项目两任务同时清理时，接手缓存的任务可能也在删除。仅串行化交接和删行，不锁网络调用。
  const key = `jm_wardrobe_purge:${input.scope.projectId}`
  await transaction.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${key})::bigint)::text)`
  const records = await wardrobeOwners(transaction, input.taskId, input.scope)
  const released = new Map(input.releasedHolds.map((hold) => [hold.holderId, hold.versionId]))
  for (const { id, hold, nextTaskId } of records) {
    // 释放期间最后一个使用者发生变化时回滚，由原任务重试，不能把未释放的缓存当作已清理。
    const expectedRelease = nextTaskId === null ? hold.versionId : undefined
    if (released.get(hold.holderId) !== expectedRelease) throw new JmStoreConflictError('state_conflict')
    const where = { id, taskId: input.taskId, ...input.scope }
    const changed =
      nextTaskId === null
        ? await transaction.jmWardrobeExtraction.deleteMany({ where })
        : await transaction.jmWardrobeExtraction.updateMany({ where, data: { taskId: nextTaskId } })
    if (changed.count !== 1) throw new JmStoreConflictError('state_conflict')
  }
}
