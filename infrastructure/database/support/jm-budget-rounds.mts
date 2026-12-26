import assert from 'node:assert/strict'
import { adminSqlExecute, adminSqlSelect, assertTestDatabaseMarker } from '../src/index.mts'

export async function assertRoundNumber(admin: string, id: string, round: number, count: number) {
  const rows = await adminSqlSelect<{ id: string }>(
    admin,
    `SELECT id FROM business.budget_reservations WHERE jm_task_id=$1 AND metadata->>'roundNumber'=$2`,
    [id, String(round)],
  )
  assert.equal(rows.length, count)
}

export async function removeReservationRound(admin: string, task: string, reservation: string | null) {
  assert.ok(reservation, '需要已持久化的真实预留编号')
  await assertTestDatabaseMarker(admin, new URL(admin).pathname.slice(1))
  const changed = await adminSqlExecute(
    admin,
    `UPDATE business.budget_reservations SET metadata = metadata - 'roundNumber' WHERE jm_task_id=$1 AND id=$2 AND metadata ? 'roundNumber'`,
    [task, reservation],
  )
  assert.equal(changed, 1)
}

export async function corruptPendingReservation(admin: string, task: string) {
  await assertTestDatabaseMarker(admin, new URL(admin).pathname.slice(1))
  const changed = await adminSqlExecute(
    admin,
    `UPDATE business.budget_reservations SET metadata = '{}' WHERE jm_task_id=$1 AND status='reserved'`,
    [task],
  )
  assert.equal(changed, 1)
}

export async function countPendingReservations(admin: string, task: string) {
  const rows = await adminSqlSelect<{ id: string }>(
    admin,
    `SELECT id FROM business.budget_reservations WHERE jm_task_id=$1 AND status='reserved'`,
    [task],
  )
  return rows.length
}
