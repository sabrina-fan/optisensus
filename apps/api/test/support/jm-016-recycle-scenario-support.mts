import assert from 'node:assert/strict'
import { adminSqlSelect } from '@optisensus/database'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { taskBody } from './jm-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { JmTaskTrashEntryView } from './jm-http-types.mts'

export type RecycleBase = {
  ctx: PermissionContext
  platform: AssetsPlatformStub
  adminUrl: string
}

export function recycleSegments(): Record<string, unknown>[] {
  return [
    { index: 0, text: '回收分段一', file: null, status: 'pending', nested: { keep: true } },
    { index: 1, text: '回收分段二', file: null, status: 'pending' },
  ]
}

export function recycleTaskBody(
  name: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return taskBody({
    name,
    script: '回收测试文案',
    scene: '回收测试场景',
    speed: 1.25,
    budget: 320,
    segments: recycleSegments(),
    ...overrides,
  })
}

export async function countRows(adminUrl: string, table: string, taskId: string): Promise<number> {
  const sql =
    table === 'jm_tasks'
      ? 'SELECT COUNT(*)::int AS count FROM "business"."jm_tasks" WHERE id = $1'
      : 'SELECT COUNT(*)::int AS count FROM "business"."jm_task_media" WHERE task_id = $1'
  const rows = await adminSqlSelect<{ count: number }>(adminUrl, sql, [taskId])
  return Number(rows[0]?.count ?? 0)
}

export function assertTrace(
  entry: JmTaskTrashEntryView,
  actions: readonly ('deleted' | 'restored' | 'purged')[],
): void {
  assert.deepEqual(
    entry.trace.map((item) => item.action),
    actions,
  )
  for (const item of entry.trace) {
    assert.equal(typeof item.at, 'string')
    assert.ok(item.at.length > 0)
    assert.equal(Number.isInteger(item.version), true)
    assert.ok(item.version >= 1)
  }
}

export function cleanupRequests(platform: AssetsPlatformStub): number {
  return platform.requests.filter((entry) => entry.pathname === '/v1/storage/cleanup/run').length
}
