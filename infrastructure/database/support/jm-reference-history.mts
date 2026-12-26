import assert from 'node:assert/strict'
import { adminSqlExecute, assertTestDatabaseMarker } from '../src/index.mts'

// 仅在合成测试库还原旧快照，第二段依然指向上一版，外层任务已有回片。
export async function restoreLegacyReference(
  admin: string,
  taskId: string,
  role: 'person' | 'product',
  previousVersion: string,
) {
  await assertTestDatabaseMarker(admin, new URL(admin).pathname.slice(1))
  const changed = await adminSqlExecute(
    admin,
    `UPDATE business.jm_tasks
     SET segments = jsonb_set(segments, $2::text[], $3::jsonb, false)
     WHERE id=$1 AND segments #>> $2::text[] IS NOT NULL AND segments #>> $2::text[] <> $3::jsonb::text`,
    [
      taskId,
      ['1', 'reference_dependencies', role],
      JSON.stringify({
        revision: 1,
        platform_version_id: previousVersion,
        stale: true,
        stale_reason: 'reference_replaced',
      }),
    ],
  )
  assert.equal(changed, 1)
}
