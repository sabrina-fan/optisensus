// Run explicitly with node --test. The ordinary offline unit suite needs no Docker.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import {
  adminSqlExecute,
  adminSqlSelect,
  provisionTestSpace,
  syntheticBatch,
  RUNTIME_ENV_KEYS as keys,
} from '../../infrastructure/database/src/index.mts'
import { startTestPostgres } from '../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../infrastructure/database/support/passwords.mts'
import { parseTemplateSnapshot } from '../../apps/api/src/templates/snapshot.ts'

const scope = {
  workspaceId: 'workspace-cylegacy',
  ownerNamespace: 'synthetic-owner-cylegacy-cy',
  workbench: 'cy',
  userId: 'user-cylegacy',
  role: 'owner',
}
const entry = 'bnd_78b880b6-216e-49bd-9710-c51b22166179'
const label = 'PRIVATE-X · v1'
const snapshot = parseTemplateSnapshot({
  style: {
    entryId: null,
    name: 'PRIVATE-title',
    library: 'opus',
    kind: 'style',
    family: '漫画',
    note: 'PRIVATE-note',
  },
  cover: { source: 'hub-example', label },
  preview: null,
  authorization: { status: 'authorized', scope: 'CY 随包风格 · ' + label, licenseId: entry, expiresAt: null },
})
function run(env: Record<string, string>, expected: number, override: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, ['tools/dev/cy-template-legacy-report.mts'], {
    env: { ...env, NODE_ENV: 'test' },
    encoding: 'utf8',
    timeout: 15000,
    input: JSON.stringify({ ...scope, ...override }),
  })
  assert.equal(result.status, expected)
  for (const url of Object.values(env)) {
    const password = new URL(url).password
    assert.ok(!result.stdout.includes(decodeURIComponent(password)), 'credential in report')
  }
  assert.ok(
    !result.stderr &&
      !/PRIVATE|cylegacy|postgres|bnd_|bcp_|snapshot|userId|password|https?:/iu.test(result.stdout),
    'unexpected diagnostic output',
  )
  return JSON.parse(result.stdout) as {
    status: string
    counts: Record<string, number>
    findings: { classification: string; batchStatus: string }[]
  }
}

async function seedHistory(url: string) {
  await adminSqlExecute(
    url,
    `INSERT INTO business.bundle_batches
(id,source,workbench,source_sha256,version,status,created_by_user_id,report,created_at,withdrawn_at)
VALUES (repeat('a',64),'cy','cy','PRIVATE',1,'withdrawn','PRIVATE','{}','2026-01-01','2026-01-03')`,
  )
  await adminSqlExecute(
    url,
    `INSERT INTO business.bundle_entries
(id,batch_id,workbench,source_key,kind,title,owner_user_id,payload,media)
VALUES ($1,repeat('a',64),'cy','PRIVATE-X','cy-style','PRIVATE-title',NULL,$2,'[]'),
('PRIVATE-personal',repeat('a',64),'cy','PRIVATE-Y','cy-style','PRIVATE','PRIVATE','{}','[]')`,
    [entry, { kind: 'style', library: 'opus', family: '漫画', note: 'PRIVATE-note', private: 'PRIVATE' }],
  )
  await adminSqlExecute(
    url,
    `INSERT INTO business.bundle_copies
(id,entry_id,workspace_id,owner_namespace,workbench,user_id,request_id,title,payload,updated_at)
VALUES ('bcp_PRIVATE',$1,$2,$3,'cy','PRIVATE','a','PRIVATE','{}',now()),
('bcp_OTHER',$1,$2,'other','cy','PRIVATE','a','PRIVATE','{}',now())`,
    [entry, scope.workspaceId, scope.ownerNamespace],
  )
}

async function checkHistory(env: Record<string, string>) {
  const templates = env[keys.templates]!
  const imports = env[keys.imports]!
  await assert.rejects(adminSqlSelect(templates, 'SELECT 1 FROM business.bundle_entries LIMIT 0'), {
    code: '42501',
  })
  await assert.rejects(adminSqlSelect(imports, 'SELECT 1 FROM business.template_versions LIMIT 0'), {
    code: '42501',
  })
  // Synthetic seed hashes are placeholders. A broken history must not look empty.
  assert.equal(run(env, 2).status, 'invalid')
  const plain = parseTemplateSnapshot({ sample: 'PRIVATE' })
  await adminSqlExecute(
    templates,
    `UPDATE business.template_versions SET snapshot=$1,snapshot_hash=$2 WHERE template_id='template-cylegacy-editing-style'`,
    [plain.snapshot, plain.snapshotHash],
  )
  assert.equal(run(env, 0).status, 'pass')
  await seedHistory(imports)
  // Publication alone never turns an unrelated style into a candidate.
  assert.equal(run(env, 0).counts.review, 0)
  await adminSqlExecute(templates, `UPDATE business.templates SET status='retired' WHERE workbench='cy'`)
  await adminSqlExecute(
    templates,
    `INSERT INTO business.templates (id,workspace_id,owner_namespace,workbench,kind,name,created_by_user_id,updated_at)
VALUES ('PRIVATE',$1,'other','cy','editing-style','PRIVATE','PRIVATE',now())`,
    [scope.workspaceId],
  )
  await adminSqlExecute(
    templates,
    `UPDATE business.template_versions SET snapshot=$1,snapshot_hash=$2,created_at='2026-01-02' WHERE template_id='template-cylegacy-editing-style'`,
    [snapshot.snapshot, snapshot.snapshotHash],
  )
  const report = run(env, 1)
  assert.deepEqual(report.counts, {
    templates: 1,
    versions: 1,
    batches: 1,
    entries: 1,
    protectedCopies: 1,
    bound: 0,
    review: 1,
  })
  assert.equal(report.findings[0]?.classification, 'legacy_candidate')
  assert.equal(report.findings[0]?.batchStatus, 'withdrawn')
  assert.deepEqual(run(env, 1), report)
}
async function checkAccess(env: Record<string, string>) {
  const templates = env[keys.templates]!
  const imports = env[keys.imports]!
  for (const override of [
    { workbench: 'ic' },
    { userId: 'PRIVATE' },
    { role: 'admin' },
    { workspaceId: 'PRIVATE' },
    { ownerNamespace: 'other' },
  ])
    assert.equal(run(env, 2, override).status, 'invalid')
  const rejected = new URL(imports)
  rejected.password = 'PRIVATE-rejected'
  for (const bad of [
    rejected.href,
    imports.replace('optisensus_test_cylegacy', 'optisensus_test_other'),
    templates,
    imports + '&host=PRIVATE',
    imports.replace('optisensus_test_cylegacy', 'PRIVATE'),
  ])
    assert.equal(run({ ...env, [keys.imports]: bad }, 2).status, 'invalid')
  await adminSqlExecute(
    env[keys.identity]!,
    `UPDATE business.memberships SET workbench_roles = jsonb_set(workbench_roles, '{entitlement-cylegacy-cy}', '"viewer"') WHERE workspace_id=$1`,
    [scope.workspaceId],
  )
  assert.equal(run(env, 2, { role: 'viewer' }).status, 'invalid')
  assert.equal(run(env, 2).status, 'invalid')
  await adminSqlExecute(
    env[keys.identity]!,
    `UPDATE business.memberships SET workbench_roles = jsonb_set(workbench_roles, '{entitlement-cylegacy-cy}', '"admin"') WHERE workspace_id=$1`,
    [scope.workspaceId],
  )
  assert.equal(run(env, 1, { role: 'admin' }).status, 'blocked')
  await adminSqlExecute(env[keys.identity]!, `DELETE FROM business.memberships WHERE workspace_id=$1`, [
    scope.workspaceId,
  ])
  assert.equal(run(env, 2, { role: 'admin' }).status, 'invalid')
}
test('CY-DATA isolated read-only report checks authorization, counts, redaction and exit status', async () => {
  const pg = await startTestPostgres()
  try {
    const batch = syntheticBatch('cylegacy')
    const { runtimeEnv } = await provisionTestSpace({
      adminUrl: pg.adminUrl,
      database: 'optisensus_test_cylegacy',
      passwords: createRolePasswords(),
      batch,
    })
    const templates = runtimeEnv[keys.templates]!
    const imports = runtimeEnv[keys.imports]!
    const env = {
      [keys.identity]: runtimeEnv[keys.identity]!,
      [keys.templates]: templates,
      [keys.imports]: imports,
    }
    await checkHistory(env)
    await checkAccess(env)
  } finally {
    await pg.stop()
  }
})
