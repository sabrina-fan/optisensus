import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Client } from 'pg'
import { startTestPostgres } from '../support/container.mts'

const migration = (name: string) =>
  readFile(new URL('../prisma/business/migrations/' + name + '/migration.sql', import.meta.url), 'utf8')

test('MP-CNY 真实旧库升级保留在途预留和原始回执，已明确币种的微元精确入账', async (t) => {
  const pg = await startTestPostgres()
  const db = new Client({ connectionString: pg.adminUrl })
  t.after(async () => {
    await db.end()
    await pg.stop()
  })
  await prepareLegacy(db)
  const extension = await migration('20270101010000_cny_amounts')
  const audit = await readFile(
    new URL('../prisma/business/migrations/20270101010000_cny_amounts/cny-check.sql', import.meta.url),
    'utf8',
  )
  const before = await legacySnapshot(db)
  await t.test('最后一张表冲突时整批扩列回滚，未触及原始记录', async () => {
    await db.query('ALTER TABLE business.jm_task_rounds ADD COLUMN spent_cny TEXT')
    await assert.rejects(db.query(extension), { code: '42701' })
    await db.query('ROLLBACK')
    for (const table of tables) {
      await assert.rejects(db.query(`SELECT fee_currency FROM business.${table}`), { code: '42703' })
    }
    await db.query('ALTER TABLE business.jm_task_rounds DROP COLUMN spent_cny')
    assert.deepEqual(await legacySnapshot(db), before)
  })
  await db.query(extension)
  await t.test('未知币种、非金额、非整数和越界数据不折算，切换前阻断', () => checkUnknowns(db, audit))
  await t.test('授权范围内重复确认同批记录，旧单、信用额度与快照保持原样', async () => {
    await verifyManifest(db, audit)
    await assertProjection(db)
    assert.deepEqual(await legacySnapshot(db), before)
  })
  await t.test('隔离负例后通过切读检查，事务回滚保留原始数据', async () => {
    await db.query('BEGIN')
    try {
      await db.query("DELETE FROM business.budget_accounts WHERE id='over'")
      await db.query("DELETE FROM business.jm_tasks WHERE id<>'plain'")
      await db.query("DELETE FROM business.jm_task_rounds WHERE id<>'plain'")
      await db.query(audit)
    } finally {
      await db.query('ROLLBACK')
    }
    await assert.rejects(db.query(audit), { code: '23514' })
    assert.deepEqual(await legacySnapshot(db), before)
  })
  await t.test('金额上界、冲突与最小权限，非法写入保留旧值', async () => {
    await assertBoundaries(db)
    assert.deepEqual(await legacySnapshot(db), before)
  })
  await t.test('按账户和订单回放并发回执，预留只结算一次', () => race(db, pg.adminUrl))
})

const tables = [
  'budget_accounts',
  'pricing_rule_terms',
  'budget_reservations',
  'ledger_entries',
  'jm_tasks',
  'jm_task_rounds',
]

async function legacySnapshot(db: Client) {
  const result: string[] = []
  for (const table of tables) {
    const rows = await db.query<{ data: string }>(`
      SELECT (SELECT jsonb_object_agg(key,value) FROM jsonb_each(to_jsonb(t))
               WHERE key <> 'fee_currency' AND right(key,4) <> '_cny')::text AS data
      FROM business.${table} t ORDER BY id`)
    result.push(...rows.rows.map((r) => r.data))
  }
  return result
}

async function checkUnknowns(db: Client, audit: string) {
  for (const table of tables) {
    const found = await db.query(`SELECT 1 FROM business.${table} t, jsonb_each(to_jsonb(t))
      WHERE right(key,4) = '_cny' AND value <> 'null'::jsonb`)
    assert.equal(found.rowCount, 0)
  }
  await assert.rejects(db.query(audit), (error: unknown) => {
    assert.ok(error instanceof Error && 'detail' in error && typeof error.detail === 'string')
    assert.equal(error.message, 'CNY conversion blocked')
    const report: unknown = JSON.parse(error.detail)
    assert.ok(Array.isArray(report))
    assert.equal(report.length, 6)
    const counts = (source: string) => {
      const entry: unknown = report.find(
        (row: unknown) => typeof row === 'object' && row !== null && 'source' in row && row.source === source,
      )
      assert.ok(
        typeof entry === 'object' && entry !== null && 'inexact' in entry && 'unknown_currency' in entry,
      )
      return [entry.inexact, entry.unknown_currency]
    }
    assert.deepEqual(counts('budget_accounts'), [1, 2])
    assert.deepEqual(counts('jm_tasks'), [2, 3])
    return true
  })
  for (const table of ['jm_tasks', 'jm_task_rounds']) {
    for (const id of ['legacy', 'unsafe']) {
      await assert.rejects(db.query(`UPDATE business.${table} SET fee_currency='CNY' WHERE id=$1`, [id]), {
        code: '23514',
      })
    }
  }
  for (const id of ['duration', 'tokens', 'over']) {
    await assert.rejects(
      db.query("UPDATE business.budget_accounts SET fee_currency='CNY' WHERE id=$1", [id]),
      { code: id === 'over' ? '22003' : '23514' },
    )
  }
}

async function assertProjection(db: Client) {
  const facts = await db.query(`
    SELECT a.limit_amount_cny,a.reserved_amount_cny,a.settled_amount_cny,
      p.estimate_amount_cny,r.estimated_amount_cny,r.measured_quantity_cny,l.reserved_delta_cny,
      j.budget_cny,j.spent_cny,j.credit_budget,h.spent_cny AS archived
    FROM business.budget_accounts a
    JOIN business.budget_reservations r ON a.id=r.account_id
    JOIN business.ledger_entries l ON l.reservation_id=r.id
    JOIN business.pricing_rule_terms p ON p.rule_id=r.pricing_rule_id AND p.unit=r.unit
    JOIN business.jm_tasks j ON j.id='plain'
    JOIN business.jm_task_rounds h ON h.task_id=j.id`)
  assert.deepEqual(facts.rows, [
    {
      limit_amount_cny: '100.000000',
      reserved_amount_cny: '3.256800',
      settled_amount_cny: '0.000000',
      estimate_amount_cny: '3.256800',
      estimated_amount_cny: '3.256800',
      measured_quantity_cny: null,
      reserved_delta_cny: '3.256800',
      budget_cny: '100.000000',
      spent_cny: '3.256800',
      credit_budget: 50,
      archived: '3.256800',
    },
  ])
}

async function assertBoundaries(db: Client) {
  await db.query('SET ROLE assets_app')
  await assert.rejects(db.query('SELECT budget_cny FROM business.jm_tasks'), { code: '42501' })
  const change = (value: string) =>
    db.query(
      "UPDATE business.pricing_rule_terms SET estimate_amount=$1 WHERE id='term' RETURNING estimate_amount_cny",
      [value],
    )
  for (const [micros, expected] of [
    ['0', '0.000000'],
    ['1', '0.000001'],
    ['3256800', '3.256800'],
    ['100000000', '100.000000'],
    ['999999999999999999', '999999999999.999999'],
  ] as const)
    assert.deepEqual((await change(micros)).rows, [{ estimate_amount_cny: expected }])
  await assert.rejects(change('1000000000000000000'), { code: '22003' })
  await assert.rejects(change('-1'), { code: '23514' })
  for (const raw of ['0.1', '1e6']) await assert.rejects(change(raw), { code: '22P02' })
  await assert.rejects(
    db.query(
      "UPDATE business.pricing_rule_terms SET estimate_amount=1,estimate_amount_cny=2 WHERE id='term'",
    ),
    { code: '428C9' },
  )
  assert.deepEqual((await change('3256800')).rows, [{ estimate_amount_cny: '3.256800' }])
  await db.query('SET ROLE jm_app')
  await assert.rejects(db.query('SELECT limit_amount_cny FROM business.budget_accounts'), { code: '42501' })
  const upper = await db.query(
    "UPDATE business.jm_tasks SET budget=9007199254740991 WHERE id='plain' RETURNING budget_cny",
  )
  assert.deepEqual(upper.rows, [{ budget_cny: '9007199254.740991' }])
  await assert.rejects(db.query("UPDATE business.jm_tasks SET spent=0.5 WHERE id='plain'"), { code: '23514' })
  await db.query("UPDATE business.jm_tasks SET budget=100000000 WHERE id='plain'")
  await db.query('RESET ROLE')
}

async function settle(db: Client) {
  await db.query('BEGIN')
  try {
    const done = await db.query(`UPDATE business.budget_reservations
      SET status='settled', settled_amount=3100000, measured_quantity=3100000, usage_id='receipt'
      WHERE id='hold' AND status='reserved' RETURNING id`)
    if (done.rowCount) {
      await db.query(`UPDATE business.budget_accounts SET reserved_amount=reserved_amount-3256800,
        settled_amount=settled_amount+3100000 WHERE id='a'`)
      await db.query(`INSERT INTO business.ledger_entries
        (id,account_id,workspace_id,owner_namespace,project_id,workbench,user_id,model,unit,task_id,
        reservation_id,kind,reserved_delta,settled_delta,idempotency_key,fee_currency)
        SELECT 'settled',account_id,workspace_id,owner_namespace,project_id,workbench,user_id,model,unit,task_id,
        id,'settle',-estimated_amount,settled_amount,'receipt',fee_currency
        FROM business.budget_reservations WHERE id='hold'`)
    }
    await db.query('COMMIT')
    return done.rowCount
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  }
}

async function race(db: Client, url: string) {
  const peer = new Client({ connectionString: url })
  await peer.connect()
  try {
    await db.query('SET ROLE assets_app')
    await peer.query('SET ROLE assets_app')
    assert.deepEqual((await Promise.all([settle(db), settle(peer)])).sort(), [0, 1])
    assert.equal(await settle(peer), 0)
    const summary = await db.query(`SELECT a.id,r.task_id,count(*)::int AS entries,
      sum(l.reserved_delta_cny) AS held,sum(l.settled_delta_cny) AS total,
      sum(l.settled_delta)::text AS legacy,r.measured_quantity_cny,
      a.limit_amount_cny-a.reserved_amount_cny-a.settled_amount_cny+a.reversed_amount_cny AS available
      FROM business.budget_accounts a JOIN business.budget_reservations r ON a.id=r.account_id
      JOIN business.ledger_entries l ON r.id=l.reservation_id GROUP BY a.id,r.id`)
    assert.deepEqual(summary.rows, [
      {
        id: 'a',
        task_id: 'order',
        entries: 2,
        held: '0.000000',
        total: '3.100000',
        legacy: '3100000',
        measured_quantity_cny: '3.100000',
        available: '96.900000',
      },
    ])
    await assert.rejects(
      db.query(`UPDATE business.ledger_entries SET idempotency_key='original' WHERE id='settled'`),
      { code: '23505' },
    )
  } finally {
    await peer.end()
    await db.query('RESET ROLE')
  }
}

async function prepareLegacy(db: Client) {
  await db.connect()
  await db.query('CREATE SCHEMA business')
  for (const role of ['assets_app', 'jm_app']) {
    if (!(await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role])).rowCount)
      await db.query('CREATE ROLE ' + role)
    await db.query('GRANT USAGE ON SCHEMA business TO ' + role)
  }
  for (const name of [
    '20261224120000_usage_ledger',
    '20261224120000_jm_library',
    '20261230100000_jm_budget_requests',
    '20261230160000_jm_editor_drafts_and_rounds',
    '20261231120000_unified_usage_units',
    '20270101005000_jm_credit_plan',
  ])
    await db.query(await migration(name))
  await db.query(await readFile(new URL('../support/cny-legacy.sql', import.meta.url), 'utf8'))
}

async function verifyManifest(db: Client, audit: string) {
  const confirm = await readFile(
    new URL('../prisma/business/migrations/20270101010000_cny_amounts/cny-confirm.sql', import.meta.url),
    'utf8',
  )
  await db.query(confirm)
  const verified = [
    ['budget_accounts', 'a'],
    ['budget_reservations', 'hold'],
    ['jm_task_rounds', 'plain'],
    ['jm_tasks', 'plain'],
    ['ledger_entries', 'reserve'],
    ['pricing_rule_terms', 'term'],
  ].map(([source, id]) => ({ source, id, currency: 'CNY', evidence: 'synthetic' }))
  const apply = (batch: unknown) => db.query('SELECT pg_temp.confirm_cny($1::jsonb)', [JSON.stringify(batch)])
  await assert.rejects(apply([...verified, { ...verified[5], id: 'missing' }]), { code: 'P0002' })
  await checkUnknowns(db, audit)
  await assert.rejects(apply([{ ...verified[0], currency: 'USD' }]), { code: '23514' })
  await apply(verified)
  await apply(verified)
}
