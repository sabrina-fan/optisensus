import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { Client } from 'pg'
import { migrateAll, provisionTestSpace, syntheticBatch } from '../src/index.mts'
import { startTestPostgres } from '../support/container.mts'
import { createRolePasswords } from '../support/passwords.mts'

test('IC-LIB-NODE 空库升级及重跑保留绑定入口和角色隔离', async (t) => {
  const pg = await startTestPostgres()
  t.after(() => pg.stop())
  const space = await provisionTestSpace({
    adminUrl: pg.adminUrl,
    database: 'optisensus_test_' + randomUUID().slice(0, 8),
    passwords: createRolePasswords(),
    batch: syntheticBatch('libnode'),
  })
  assert.match((await migrateAll(space.migrationEnv)).business, /No pending migrations to apply/u)
  const lock = "SELECT business.lock_ic_reference_target('ws','ns','canvas',1,'node') AS available"
  const bind = "SELECT business.bind_ic_canvas_imports('{}'::jsonb)"
  const inner = "SELECT business.bind_ic_canvas_import_resources('{}'::jsonb)"
  for (const role of ['ASSETS', 'CANVAS', 'IDENTITY']) {
    const connectionString = space.runtimeEnv['OPTISENSUS_' + role + '_DATABASE_URL']
    assert.ok(connectionString)
    const db = new Client({ connectionString })
    await db.connect()
    try {
      assert.equal(
        (await db.query<{ current_user: string }>('SELECT current_user')).rows[0]?.current_user,
        role.toLowerCase() + '_app',
      )
      await assert.rejects(db.query(inner), { code: '42501' })
      if (role === 'ASSETS') {
        assert.deepEqual((await db.query(lock)).rows, [{ available: false }])
        await assert.rejects(db.query('SELECT document FROM business.canvas_projects LIMIT 1'), {
          code: '42501',
        })
      } else await assert.rejects(db.query(lock), { code: '42501' })
      if (role === 'CANVAS') {
        await assert.rejects(
          db.query('SELECT business.bind_ic_canvas_imports($1::jsonb)', [
            JSON.stringify({
              canvasId: 'missing',
              workspaceId: 'ws',
              ownerNamespace: 'ns',
              expectedVersion: 1,
              inline: { node: { id: 'forged' } },
            }),
          ]),
          { code: 'P0001', message: 'IC011_CANVAS_DOCUMENT_MISMATCH' },
        )
        assert.equal(
          (
            await db.query<{ allowed: boolean }>(
              "SELECT has_function_privilege('business.bind_ic_canvas_imports(jsonb)','EXECUTE') AS allowed",
            )
          ).rows[0]?.allowed,
          true,
        )
      } else await assert.rejects(db.query(bind), { code: '42501' })
    } finally {
      await db.end()
    }
  }
})
