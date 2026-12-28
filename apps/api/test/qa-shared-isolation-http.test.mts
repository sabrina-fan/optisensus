import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import { observeWrites } from './support/qa-shared-observe.mts'
import { createRevisions, generateFinal, recycleFinal } from './support/qa-shared-cy.mts'
import { restartNarration } from './support/qa-shared-jm.mts'
import { assertUnchanged } from './support/qa-shared-compare.mts'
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
  createSameNameDeliveries,
  verifyAssetRenames,
  verifyCrossWorkbenchProjectsDenied,
  verifyInitialSameName,
  verifyProjectRenames,
  verifySameNameExports,
} from './support/qa-shared-export-rename-checks.mts'
import {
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
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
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

test('三台同名项目与素材改名、真实交付、画布重导、成片及任务回收逐次隔离', async () => {
  const ws = await prepareSharedWorkspace(context(), env.platform, 'same-name', observeWrites)
  await verifyInitialSameName(ws, SAME_NAME)
  const initial = await createWorkbenchRecords(ws)
  const records = { ...initial, task: await restartNarration(ws, initial.task) }
  await createRevisions(ws)
  const entry = await generateFinal(ws)
  const deliveries = await createSameNameDeliveries(ws, records)
  const download = await verifySameNameExports(ws, deliveries)
  const snapshots = await snapshotsOf(ws)
  const renamed = await verifyProjectRenames(ws, snapshots)
  const assetRenamed = await verifyAssetRenames(ws, renamed)
  await recycleFinal(ws, entry)
  await verifySameNameDeleteAndRestore(ws, records, download)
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
  const deliveries = await createSameNameDeliveries(ws, 'closure-fixture')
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

test('隔离快照忽略临时签发时间，能发现 ID 与版本不变的内容篡改', () => {
  const original = {
    id: 'same',
    version: 1,
    updatedAt: 't1',
    document: { nodes: [{ text: '原文' }] },
    history: [{ sha256: 'a' }],
  }
  const later = { ...original, updatedAt: 't2' }
  assertUnchanged(original, later, '时间变化')
  assert.throws(
    () => assertUnchanged(original, { ...later, document: { nodes: [{ text: '改写' }] } }, '节点'),
    assert.AssertionError,
  )
  assert.throws(
    () => assertUnchanged(original, { ...later, history: [{ sha256: 'b' }] }, '历史'),
    assert.AssertionError,
  )
})
