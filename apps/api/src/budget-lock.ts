import type { BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'

// 与结算共用单任务事务锁，防止旧请求的拒绝回执覆盖已取号的预留。
export function lockedBudget<T>(
  client: ConnectedBusinessClient,
  taskId: string,
  write: (tx: BusinessTransaction) => Promise<T>,
) {
  return client.$transaction(async (tx) => {
    await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`budget:${taskId}`})::bigint)::text)`
    return write(tx)
  })
}
