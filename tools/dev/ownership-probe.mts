import { permissions } from './ownership.mts'
const rows = [
  { owner: 'modules/infinite-canvas/probe', role: 'probe_ic', table: 'ic_records', model: 'icRecord' },
  { owner: 'modules/cy-studio/probe', role: 'probe_cy', schema: 'cy', table: 'records', model: 'cyRecord' },
  { owner: 'modules/jimeng/probe', role: 'probe_jm', schema: 'jm', table: 'records', model: 'jmRecord' },
]
function exercise(role: string, own: string, other: string) {
  const statements = [
    'SELECT * FROM ' + other,
    'INSERT INTO ' + other + ' VALUES (7)',
    'UPDATE ' + other + ' SET v=8',
    'DELETE FROM ' + other,
    'TRUNCATE ' + other,
  ]
  return [
    'SET LOCAL ROLE ' + role + ';',
    'INSERT INTO ' + own + ' VALUES (1);',
    'UPDATE ' + own + ' SET v=2;',
    'SELECT v FROM ' + own + ';',
    'DELETE FROM ' + own + ';',
    ...statements.map(
      (sql) =>
        'DO $$ BEGIN EXECUTE ' +
        "'" +
        sql +
        "'" +
        "; RAISE EXCEPTION 'unexpected permission'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;",
    ),
    'RESET ROLE;',
  ].join('\n')
}
export function ownershipProbe() {
  return [
    'BEGIN;',
    'CREATE SCHEMA cy; CREATE SCHEMA jm;',
    ...rows.map(
      (r) =>
        'CREATE ROLE ' +
        r.role +
        ' NOLOGIN; CREATE TABLE ' +
        (r.schema ?? 'public') +
        '.' +
        r.table +
        ' (v integer);',
    ),
    'GRANT USAGE ON SCHEMA public,cy,jm TO probe_cy, probe_jm, probe_ic;',
    permissions(rows),
    ...rows.flatMap((r) =>
      rows
        .filter((o) => o !== r)
        .map((o) =>
          exercise(r.role, (r.schema ?? 'public') + '.' + r.table, (o.schema ?? 'public') + '.' + o.table),
        ),
    ),
    'ROLLBACK;',
  ].join('\n')
}
