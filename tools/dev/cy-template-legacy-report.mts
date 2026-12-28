// Trusted release runner only. Its authenticated scope is rechecked against the
// offline copy. No session, administrator connection or raw inventory is exported.
import { canManageWorkbench, isIdentifier, isWorkbenchRole } from '../../apps/api/src/access-policy.ts'
import {
  adminSqlTransaction,
  DATABASE_MARKER,
  resolveRuntimeUrl,
  RUNTIME_ENV_KEYS,
  TEST_DATABASE_PATTERN,
  type EnvRecord,
  type SqlExecutor,
} from '../../infrastructure/database/src/index.mts'
import { fingerprint, requireValid } from './cy-template-legacy-input.mts'
import { inventoryCyTemplates } from './cy-template-legacy.mts'

function authorizedScope(value: unknown) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value))
  const { workspaceId, ownerNamespace, workbench, userId, role } = value as Record<string, unknown>
  requireValid(workbench === 'cy' && isIdentifier(workspaceId) && isIdentifier(ownerNamespace))
  requireValid(isIdentifier(userId) && isWorkbenchRole(role) && canManageWorkbench(role))
  return { workspaceId, ownerNamespace, workbench, userId, role }
}

function offlineUrls(env: EnvRecord) {
  function urlFor(module: 'identity' | 'templates' | 'imports') {
    const url = new URL(resolveRuntimeUrl(module, env[RUNTIME_ENV_KEYS[module]]))
    requireValid(url.hostname === '127.0.0.1' && url.port && url.search === '?schema=business')
    requireValid(TEST_DATABASE_PATTERN.test(url.pathname.slice(1)))
    return url
  }
  const identity = urlFor('identity')
  const templates = urlFor('templates')
  const imports = urlFor('imports')
  for (const db of [templates, imports])
    requireValid(db.host === identity.host && db.pathname === identity.pathname)
  return { identity: identity.href, templates: templates.href, imports: imports.href }
}

// adminSqlTransaction supplies BEGIN/COMMIT/ROLLBACK using exactly the URL
// passed in. Each participant connects only as its existing runtime role.
async function readOnly(q: SqlExecutor, snapshot?: string) {
  await q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
  if (snapshot !== undefined) {
    // PostgreSQL SET TRANSACTION SNAPSHOT accepts a literal, never user input.
    requireValid(/^[0-9A-F]+-[0-9A-F]+-[0-9]+$/u.test(snapshot))
    await q(`SET TRANSACTION SNAPSHOT '${snapshot}'`)
  }
  await q("SET LOCAL statement_timeout = '10s'")
  await q("SET LOCAL idle_in_transaction_session_timeout = '60s'")
  await q('SET LOCAL search_path = pg_catalog')
}

async function authorize(q: SqlExecutor, scope: ReturnType<typeof authorizedScope>) {
  await readOnly(q)
  const marker = await q(
    "SELECT shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname=current_database()",
  )
  requireValid(marker.rows[0]?.marker === DATABASE_MARKER)
  const result = await q(
    `SELECT pg_export_snapshot() AS snapshot
FROM business.workbench_entitlements e
JOIN business.workspaces w ON w.id=e.workspace_id
JOIN business.memberships m ON m.workspace_id=w.id
WHERE e.workbench='cy' AND w.id=$1 AND e.owner_namespace=$2 AND m.user_id=$3 AND (m.workbench_roles ->> e.id)=$4`,
    [scope.workspaceId, scope.ownerNamespace, scope.userId, scope.role],
  )
  const snapshot = result.rows[0]?.snapshot
  requireValid(result.rowCount === 1 && typeof snapshot === 'string')
  return snapshot
}

// Both queries use the same predicate and snapshot. Never emit a partial result.
async function project(q: SqlExecutor, fields: string, source: string, params: string[] = []) {
  const total = await q('SELECT count(*)::int AS n ' + source, params)
  const count = total.rows[0]?.n
  const { rows } = await q('SELECT ' + fields + ' ' + source, params)
  requireValid(rows.length === count)
  return { count, rows }
}
const templateFilter = `WHERE t.workspace_id=$1 AND t.owner_namespace=$2 AND t.workbench='cy' AND t.kind='editing-style'`
async function readTemplates(q: SqlExecutor, params: string[]) {
  const templates = await project(
    q,
    `id, workspace_id AS "workspaceId", owner_namespace AS "ownerNamespace", workbench, kind, latest_version AS "latestVersion"`,
    'FROM business.templates t ' + templateFilter,
    params,
  )
  const versions = await project(
    q,
    `v.id,v.template_id AS "templateId",v.version,v.snapshot,v.snapshot_hash AS "snapshotHash",
to_char(v.created_at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"`,
    'FROM business.template_versions v JOIN business.templates t ON v.template_id=t.id ' + templateFilter,
    params,
  )
  return { templates, versions }
}
const shared = `JOIN business.bundle_batches b ON e.batch_id=b.id AND e.workbench=b.workbench
WHERE b.source='cy' AND b.workbench='cy' AND e.kind='cy-style' AND e.owner_user_id IS NULL`
async function readBundles(q: SqlExecutor, params: string[]) {
  const batches = await project(
    q,
    `id,source,workbench,version,status,
to_char(created_at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
to_char(withdrawn_at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "withdrawnAt"`,
    "FROM business.bundle_batches WHERE source='cy' AND workbench='cy'",
  )
  const entries = await project(
    q,
    `e.id,e.batch_id AS "batchId",e.workbench,e.kind,NULL AS "ownerUserId",e.source_key AS "sourceKey",e.title,
jsonb_build_object('kind',e.payload->'kind','library',e.payload->'library','family',e.payload->'family',
'note',e.payload->'note','coverSource',e.payload->'coverSource','previewSource',e.payload->'previewSource') AS payload`,
    'FROM business.bundle_entries e ' + shared,
  )
  const copies = await project(
    q,
    `c.id,c.entry_id AS "entryId",c.workspace_id AS "workspaceId",c.owner_namespace AS "ownerNamespace",c.workbench`,
    `FROM business.bundle_copies c JOIN business.bundle_entries e ON c.entry_id=e.id AND c.workbench=e.workbench
${shared} AND c.workspace_id=$1 AND c.owner_namespace=$2`,
    params,
  )
  return { batches, entries, copies }
}

export async function reportCyTemplateLegacy(authorized: unknown, env: EnvRecord) {
  try {
    const access = authorizedScope(authorized)
    const { workspaceId, ownerNamespace, workbench } = access
    const urls = offlineUrls(env)
    const params = [workspaceId, ownerNamespace]
    return await adminSqlTransaction(urls.identity, async (identity) => {
      const snapshot = await authorize(identity, access)
      const { templates, versions } = await adminSqlTransaction(urls.templates, async (q) => {
        await readOnly(q, snapshot)
        return readTemplates(q, params)
      })
      const { batches, entries, copies } = await adminSqlTransaction(urls.imports, async (q) => {
        await readOnly(q, snapshot)
        return readBundles(q, params)
      })
      const report = inventoryCyTemplates({
        format: 'cy-template-legacy-v1',
        complete: true,
        scope: { workspaceId, ownerNamespace, workbench },
        counts: {
          templates: templates.count,
          versions: versions.count,
          batches: batches.count,
          entries: entries.count,
          copies: copies.count,
        },
        templates: templates.rows,
        versions: versions.rows,
        batches: batches.rows,
        entries: entries.rows,
        copies: copies.rows,
      })
      return { ...report, scopeRef: fingerprint(workspaceId, ownerNamespace, workbench) }
    })
  } catch {
    return { status: 'invalid', reason: 'offline_inventory_unavailable' } as const
  }
}
async function readScope() {
  try {
    requireValid(process.argv.length === 2)
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of process.stdin) {
      requireValid(Buffer.isBuffer(chunk))
      size += chunk.length
      requireValid(size <= 4096)
      chunks.push(chunk)
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as unknown
  } catch {
    return null
  }
}
if (import.meta.main) {
  const report = await reportCyTemplateLegacy(await readScope(), process.env)
  process.exitCode = report.status === 'pass' ? 0 : report.status === 'blocked' ? 1 : 2
  process.stdout.write(JSON.stringify(report) + '\n')
}
