import assert from 'node:assert/strict'
import { adminSqlTransaction, adminSqlSelect } from '../src/admin-sql.mts'

export async function reversalState(adminUrl: string, reservation: string) {
  return adminSqlSelect(
    adminUrl,
    `select r.reversed_amount, a.reversed_amount as account,
 (select count(*) from business.ledger_entries where reservation_id=r.id and kind='reversal') as entries
 from business.budget_reservations r join business.budget_accounts a on a.id=r.account_id where r.id=$1`,
    [reservation],
  )
}

export async function queuedWrite<T>(
  adminUrl: string,
  lock: { pricing: string } | { reservation: string },
  write: () => Promise<T>,
  change: () => Promise<unknown>,
) {
  const { pending } = await adminSqlTransaction(adminUrl, async (execute) => {
    if ('pricing' in lock) await execute('select pg_advisory_xact_lock(hashtext($1)::bigint)', [lock.pricing])
    else
      assert.equal(
        (
          await execute('select id from business.budget_reservations where id=$1 for update', [
            lock.reservation,
          ])
        ).rowCount,
        1,
      )
    const pending = write()
    const deadline = Date.now() + 3500
    do {
      const blocked = await execute(
        'select 1 from pg_locks where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))',
      )
      if (blocked.rowCount) {
        await change()
        return { pending }
      }
    } while (Date.now() < deadline)
    throw new Error('请求未进入账本锁等待')
  })
  return pending
}
