import { adminSqlTransaction } from '@optisensus/database'
// 使用 project_app 的独立连接。共享锁只保护任务可见性，不串行化现有审批、渲染和修订。
// 事务随请求结束或连接断开释放，不占用执行渲染所需的 Prisma 池。
export function withEditActivity<T>(projectUrl: string, id: string, operation: () => Promise<T>): Promise<T> {
  return adminSqlTransaction(projectUrl, async (query) => {
    await query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 805))', [id])
    return operation()
  })
}
