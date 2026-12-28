import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  expireImportLease,
  withUnavailableHoldLookup,
  failImportLeaseWrite,
  observeOutbox,
  holdCanvasLock,
  readImportRecords,
} from '../../../../infrastructure/database/support/ic011-import-lease-probe.mts'
import {
  readIc011PendingAssetOutboxes,
  readIc011StoredReceipt,
  readIc011AssetOutboxStatus,
  findIc011PersonalReferenceByTarget,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, openCanvas } from './canvas-http-client.mts'
import type { IcWorkspace } from './personal-assets-http-setup.mts'
import {
  savedCanvas,
  bindingOf,
  canvasNode,
  groupOf,
  saveDocument,
  codeOf,
} from './personal-assets-http-canvas-shared.mts'
import {
  adminKey,
  adminUrlOf,
  createImageEntry,
  nodeChange,
} from './personal-assets-http-canvas-integrity-fixtures.mts'
import { taskWorkerEnv } from './tasks-env.mts'
import { startWorkerProcess } from './worker-process.mts'

type Outbox = Awaited<ReturnType<typeof readIc011PendingAssetOutboxes>>[number]
type Scenario =
  | 'waiting'
  | 'late'
  | 'release-failure'
  | 'personal-late'
  | 'hold-failure'
  | 'renew-failure'
  | 'claim-failure'
  | 'lookup-failure'

async function workerDrain(env: ApiHttpTestEnvironment, row: Outbox, beforeClaim?: () => Promise<void>) {
  const adminUrl = adminUrlOf(env)
  const workerId = 'ic011-' + randomUUID()
  const eventStart = env.platform.holdEvents.length
  await observeOutbox(adminUrl, row.id, { workerId }, async (done) => {
    const worker = await startWorkerProcess({
      env: taskWorkerEnv({
        runtimeEnv: env.space.runtimeEnv,
        simulatorUrl: env.platform.url,
        extraEnv: { OPTISENSUS_WORKER_ID: workerId },
      }),
    })
    try {
      await beforeClaim?.()
      await done
    } finally {
      await worker.stop()
    }
  })
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, row.id), 'done')
  assert.ok(
    env.platform.holdEvents
      .slice(eventStart)
      .some(
        (e) =>
          e.action === 'release' &&
          e.holderId === row.holderId &&
          e.versionId === row.platformVersionId &&
          e.outcome === 'released',
      ),
  )
}

async function setup(ctx: FlowContext, env: ApiHttpTestEnvironment, workspace: IcWorkspace, mode: Scenario) {
  const group = groupOf(workspace)
  const { platform } = env
  const adminUrl = adminUrlOf(env)
  const image = await createImageEntry(ctx, workspace, 91)
  assert.ok(image.assetVersionId)
  const original = platform.activeHolds(image.assetVersionId)
  assert.ok(original.length)
  const canvas = await createCanvas(ctx, group, { name: '导入丢租 ' + mode })
  const node = canvasNode('image', '迟到节点', 80)
  const key = adminKey(workspace)
  const receipt = await readIc011StoredReceipt(adminUrl, key)
  const gate = platform.pauseNextHold()
  const request = {
    ...nodeChange(group, canvas, [node]),
    imports: [{ nodeId: node.id, entryId: image.id, requestId: randomUUID() }],
  }
  const saving = saveDocument(ctx, request)
  return {
    request,
    env,
    group,
    platform,
    adminUrl,
    original,
    canvas,
    node,
    key,
    receipt,
    gate,
    saving,
    mode,
    version: image.assetVersionId,
  }
}

type Fixture = Awaited<ReturnType<typeof setup>>

async function loseWhileWaiting(f: Fixture, project: Outbox, personal: Outbox) {
  await holdCanvasLock(f.adminUrl, f.canvas.id, async (assertWaiting) => {
    await observeOutbox(f.adminUrl, personal.id, 'renewed', async (renewed) => {
      f.gate.release()
      await renewed
    })
    await workerDrain(f.env, project, async () => {
      await assertWaiting()
      const rows = await readIc011PendingAssetOutboxes(f.adminUrl, f.key)
      const renewed = rows.find((row) => row.id === project.id)
      assert.ok(renewed)
      assert.equal(f.platform.isHeld(project.platformVersionId, project.holderId), true)
      await expireImportLease(f.adminUrl, renewed)
    })
    assert.equal(f.platform.isHeld(project.platformVersionId, project.holderId), false)
  })
}

async function losePersonal(f: Fixture, project: Outbox, personal: Outbox) {
  const next = f.mode === 'personal-late' ? f.platform.pauseNextHold() : undefined
  try {
    if (next) {
      f.gate.release()
      await waitForHold(next.started, f.saving)
      assert.equal(f.platform.isHeld(project.platformVersionId, project.holderId), true)
    }
    assert.equal(f.platform.isHeld(personal.platformVersionId, personal.holderId), false)
    await expireImportLease(f.adminUrl, personal)
    await workerDrain(f.env, personal)
    if (!next) f.platform.failNext('hold')
  } finally {
    next?.release()
  }
}

function waitForHold(started: Promise<void>, saving: Fixture['saving']) {
  return Promise.race([
    started,
    saving.then((response) => assert.fail(`未进入持有即返回 HTTP ${response.status}`)),
  ])
}

async function failLeaseQuery(f: Fixture, project: Outbox, stage: 'renew' | 'claim') {
  const drop = await failImportLeaseWrite(f.adminUrl, project.holderId, stage)
  try {
    f.gate.release()
    await f.saving
  } finally {
    await drop()
  }
}

async function loseLease(f: Fixture) {
  const { gate, platform, adminUrl, key, canvas, node } = f
  try {
    await waitForHold(gate.started, f.saving)
    const rows = await readIc011PendingAssetOutboxes(adminUrl, key)
    const project = rows.find((item) => item.holderId.startsWith(`canvas-personal:${canvas.id}:${node.id}:`))
    assert.ok(project)
    const personal = rows.find(
      (row) => row.leaseOwner === project.leaseOwner && row.platformVersionId === f.version,
    )
    assert.ok(personal)
    assert.equal(platform.isHeld(project.platformVersionId, project.holderId), false)
    if (f.mode === 'waiting') {
      await loseWhileWaiting(f, project, personal)
    } else if (f.mode === 'personal-late' || f.mode === 'hold-failure') {
      await losePersonal(f, project, personal)
    } else if (f.mode === 'renew-failure') {
      await failLeaseQuery(f, project, 'renew')
    } else {
      await expireImportLease(adminUrl, project)
      await workerDrain(f.env, project)
      assert.equal(platform.isHeld(project.platformVersionId, project.holderId), false)
      if (f.mode === 'lookup-failure') {
        await withUnavailableHoldLookup(adminUrl, async () => {
          gate.release()
          await f.saving
        })
      }
      if (f.mode === 'claim-failure') await failLeaseQuery(f, project, 'claim')
      if (f.mode === 'release-failure') platform.failNext('release')
    }
    return { project, personal }
  } finally {
    gate.release()
  }
}

async function verifyRecovery(f: Fixture, project: Outbox) {
  const rows = await readIc011PendingAssetOutboxes(f.adminUrl, f.key)
  const pending = rows.filter(
    (row) => row.holderId === project.holderId && row.platformVersionId === project.platformVersionId,
  )
  assert.equal(pending.length, 1, '迟到持有释放失败应保留一条可恢复的项目 outbox')
  assert.equal(f.platform.isHeld(project.platformVersionId, project.holderId), true)
  const events = f.platform.holdEvents
    .filter((event) => event.holderId === project.holderId && event.versionId === project.platformVersionId)
    .map(({ action, outcome }) => [action, outcome])
  const expected = [
    ['release', 'released'],
    ['acquire', 'active'],
  ]
  if (f.mode === 'release-failure') expected.push(['release', 'fault'])
  assert.deepEqual(events, expected, f.mode)
  const [recovery] = pending
  assert.ok(recovery)
  await workerDrain(f.env, recovery)
}

async function retryOnce(ctx: FlowContext, f: Fixture, project: Outbox) {
  const { request, platform, canvas, adminUrl, key, node } = f
  const saved = savedCanvas(await saveDocument(ctx, request))
  assert.equal(saved.version, canvas.version + 1)
  assert.equal(saved.document.nodes.length, 1)
  assert.equal(saved.document.media.length, 1)
  const [stored] = saved.document.nodes
  assert.ok(stored)
  const binding = bindingOf(stored)
  const reference = await findIc011PersonalReferenceByTarget(adminUrl, {
    ...key,
    target: `canvas:${canvas.id}:node:${node.id}`,
  })
  assert.ok(reference)
  const receipt = await readIc011StoredReceipt(adminUrl, key)
  assert.equal(receipt.revision, f.receipt.revision + 1)
  const requestCount = platform.requests.length
  assert.deepEqual(savedCanvas(await saveDocument(ctx, request)), saved)
  assert.equal(platform.requests.length, requestCount)
  assert.deepEqual(await readIc011StoredReceipt(adminUrl, key), receipt)
  assert.deepEqual(await readImportRecords(adminUrl, canvas.id, binding.versionId), {
    assets: 1,
    refs: 1,
    links: 1,
  })
  assert.equal(platform.isHeld(project.platformVersionId, project.holderId), false)
  assert.deepEqual(platform.activeHolds(f.version).sort(), [...f.original, reference.holderId].sort())
  const holders = platform.activeHolds(binding.versionId)
  assert.equal(holders.length, 1)
  assert.ok(holders[0]?.startsWith(`canvas-personal:${canvas.id}:${node.id}:`))
  assert.deepEqual(await readIc011PendingAssetOutboxes(adminUrl, key), [])
}

async function runScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  mode: Scenario,
) {
  const f = await setup(ctx, env, workspace, mode)
  const { adminUrl, key, canvas, group, platform, node } = f
  const { project, personal } = await loseLease(f)
  const response = await f.saving
  assert.equal(response.status, 409, `${mode} 丢租后不能保存，实际 HTTP ${response.status}`)
  assert.equal(codeOf(response), 'PERSONAL_ASSET_CONFLICT')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
  assert.deepEqual(await readIc011StoredReceipt(adminUrl, key), f.receipt)
  assert.deepEqual(await readImportRecords(adminUrl, canvas.id, project.platformVersionId), {
    assets: 0,
    refs: 0,
    links: 0,
  })
  assert.equal(
    await findIc011PersonalReferenceByTarget(adminUrl, {
      ...key,
      target: `canvas:${canvas.id}:node:${node.id}`,
    }),
    undefined,
  )
  const personalAttempts = platform.holdEvents.filter(
    (event) => event.holderId === personal.holderId && event.action === 'acquire',
  )
  if (mode === 'waiting' || mode === 'personal-late' || mode === 'hold-failure') {
    assert.deepEqual(
      personalAttempts.map((e) => e.outcome),
      [mode === 'hold-failure' ? 'fault' : 'active'],
    )
  } else {
    assert.deepEqual(personalAttempts, [])
  }
  if (mode === 'release-failure' || mode === 'claim-failure' || mode === 'lookup-failure')
    await verifyRecovery(f, project)
  assert.deepEqual(await readIc011PendingAssetOutboxes(adminUrl, key), [])
  assert.deepEqual(platform.activeHolds(f.version), f.original)
  assert.deepEqual(platform.activeHolds(project.platformVersionId), [], 'Worker 清理后迟到的持有不能泄漏')
  await retryOnce(ctx, f, project)
}

export async function runLateImport(ctx: FlowContext, env: ApiHttpTestEnvironment, workspace: IcWorkspace) {
  await runScenario(ctx, env, workspace, 'late')
  await runScenario(ctx, env, workspace, 'release-failure')
  await runScenario(ctx, env, workspace, 'waiting')
  await runScenario(ctx, env, workspace, 'personal-late')
  await runScenario(ctx, env, workspace, 'hold-failure')
  await runScenario(ctx, env, workspace, 'renew-failure')
  await runScenario(ctx, env, workspace, 'claim-failure')
  await runScenario(ctx, env, workspace, 'lookup-failure')
}
