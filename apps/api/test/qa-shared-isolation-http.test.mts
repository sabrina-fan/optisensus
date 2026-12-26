import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { verifyWorkbenchClosureScenario } from './support/qa-shared-closure-checks.mts'
import { verifySameNameDeleteAndRestore } from './support/qa-shared-delete-restore-checks.mts'
import {
  snapshotsOf,
  verifyAssetRenames,
  verifyCrossWorkbenchProjectsDenied,
  verifyInitialSameName,
  verifyProjectRenames,
  verifySameNameExports,
} from './support/qa-shared-export-rename-checks.mts'
import {
  createSameNameDeliveries,
  createWorkbenchRecords,
  listArchivesOf,
  listRecordsOf,
  prepareSharedWorkspace,
  SAME_NAME,
} from './support/qa-shared-shared-setup.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'qashared',
    label: 'QA-SHARED 隔离与关闭 API',
  })
})

after(async () => {
  await env?.stop()
})

function context(): PermissionContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

test('同名工程在三类工作台分别改名、删除、恢复和导出互不影响', async () => {
  const ws = await prepareSharedWorkspace(context(), env.platform, 'same-name')
  await verifyInitialSameName(ws, SAME_NAME)
  const deliveries = await createSameNameDeliveries(ws)
  const records = await createWorkbenchRecords(ws)
  await verifySameNameExports(ws, deliveries)
  const snapshots = await snapshotsOf(ws)
  const renamed = await verifyProjectRenames(ws, snapshots)
  const assetRenamed = await verifyAssetRenames(ws, renamed)
  await verifySameNameDeleteAndRestore(ws, records)
  await verifyCrossWorkbenchProjectsDenied(ws)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    assert.deepEqual(await listArchivesOf(ws, workbench), assetRenamed[workbench].archives)
  }
  const finalRecords = await listRecordsOf(ws)
  assert.equal(finalRecords.canvases.length, 1)
  assert.notEqual(finalRecords.canvases[0], records.canvas.id)
  assert.equal(finalRecords.clips[0]?.clipId, records.clip.clipId)
  assert.equal(finalRecords.clips[0]?.status, 'ready')
  assert.equal(finalRecords.tasks[0], records.task.id)
  assert.deepEqual(finalRecords.trash, [])
})

test('依次关闭其他工作台保留持有，单模块回退不影响其他结果与历史', async () => {
  const ws = await prepareSharedWorkspace(context(), env.platform, 'closures')
  const deliveries = await createSameNameDeliveries(ws)
  await createWorkbenchRecords(ws)
  const beforeRecords = await listRecordsOf(ws)
  const record = await verifyWorkbenchClosureScenario(ws, deliveries, beforeRecords)
  assert.deepEqual(record.closeOrder, ['cy', 'ic'])
  assert.equal(record.remaining, 'jm')
  assert.equal(record.holdsRetained, true)
  assert.equal(record.regrantedNamespacesDistinct, true)
  assert.equal(record.jmProjectAfterRollback, 'JM 回退后工程')
  assert.equal(record.jmAssetsAfterRollback, 2)
  assert.equal(record.jmArchivesAfterRollback, 2)
  console.log(`QA_SHARED_CLOSURE_RECORD ${JSON.stringify(record)}`)
})
