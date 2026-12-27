import assert from 'node:assert/strict'
import { storageCleanupFixture } from '../../../../infrastructure/database/support/qa-storage-cleanup-runtime-db.mts'
import { cosDisposition, cosTestPrefix, retainedCosManifest } from './qa-shared-cos-retention.mts'
import { syntheticPng } from './assets-http-flow.mts'
import { startQaLoadEnvironment, type QaLoadEnvironment } from './qa-load-environment.mts'
import {
  assertCloseAndRegrant,
  assertCrossScopeDenied,
  assertReadableOriginal,
  assertViewerIsReadOnly,
  prepareRealWorkspace,
  type RealWorkspace,
} from './qa-shared-real-external-fixtures.mts'
import {
  assertReadyRegisteredVersions,
  cleanupRegisteredObjects,
  type CleanupOutcome,
} from './qa-shared-real-external-cleanup.mts'
import {
  FINAL_COS_PREFIX,
  WORKBENCHES,
  assertServiceOutputClean,
  createStorageCleanupClient,
  newRunId,
  requiredEnv,
  shortTag,
} from './qa-shared-real-external-common.mts'

type CosInputs = {
  runId: string
  tag: string
  fileNames: readonly [string, string, string, string]
  secretId: string
  secretKey: string
  cleanupClient: ReturnType<typeof createStorageCleanupClient> | null
}

type CosState = {
  env?: QaLoadEnvironment
  namespaces: string[]
  cleanupRecords: CleanupOutcome[]
  primaryError?: unknown
}

function createCosInputs(): CosInputs {
  const runId = newRunId()
  const tag = shortTag(runId)
  return {
    runId,
    tag,
    fileNames: [
      `qa-shared-${tag}-ic-v1.png`,
      `qa-shared-${tag}-cy-v1.png`,
      `qa-shared-${tag}-jm-v1.png`,
      `qa-shared-${tag}-cy-v2.png`,
    ],
    secretId: requiredEnv('PLATFORM_COS_SECRET_ID'),
    secretKey: requiredEnv('PLATFORM_COS_SECRET_KEY'),
    cleanupClient:
      cosDisposition(process.env.QA_SHARED_COS_CLEANUP) === 'delete'
        ? createStorageCleanupClient(runId)
        : null,
  }
}

function selectedCosPlatformEnv(inputs: CosInputs): Record<string, string> {
  assert.equal(requiredEnv('PLATFORM_COS_PREFIX'), FINAL_COS_PREFIX)
  return {
    PLATFORM_STORAGE_DRIVER: 'cos',
    PLATFORM_COS_BUCKET: requiredEnv('PLATFORM_COS_BUCKET'),
    PLATFORM_COS_REGION: requiredEnv('PLATFORM_COS_REGION'),
    PLATFORM_COS_SECRET_ID: inputs.secretId,
    PLATFORM_COS_SECRET_KEY: inputs.secretKey,
    PLATFORM_COS_READ_EXISTING: 'false',
    PLATFORM_COS_PREFIX: cosTestPrefix(inputs.runId),
    PLATFORM_COS_DIRECT_UPLOAD: 'false',
    PLATFORM_STORAGE_PART_SIZE_BYTES: '8',
    PLATFORM_STORAGE_GRACE_MS: inputs.cleanupClient ? '0' : '86400000',
    PLATFORM_STORAGE_RETENTION_MS: inputs.cleanupClient ? '0' : '86400000',
    PLATFORM_STORAGE_CLEANUP_INTERVAL_MS: '86400000',
  }
}

async function startCosEnvironment(state: CosState, inputs: CosInputs): Promise<QaLoadEnvironment> {
  const env = await startQaLoadEnvironment({
    runId: inputs.runId,
    platformEntry: 'platform/api/src/main.ts',
    platformEnv: selectedCosPlatformEnv(inputs),
    extraServiceClients: (context) =>
      inputs.cleanupClient ? [inputs.cleanupClient.grant(context.manifest)] : [],
    serviceSecrets: [inputs.secretId, inputs.secretKey],
  })
  state.env = env
  return env
}

async function prepareCosWorkspace(
  state: CosState,
  inputs: CosInputs,
  env: QaLoadEnvironment,
): Promise<RealWorkspace> {
  const ws = await prepareRealWorkspace(env, inputs.runId, inputs.fileNames, (namespace) =>
    state.namespaces.push(namespace),
  )
  assert.deepEqual(
    state.namespaces,
    WORKBENCHES.map((workbench) => ws.namespaces[workbench]),
  )
  if (inputs.cleanupClient)
    assert.equal(inputs.cleanupClient.grant(env.context.manifest).identityType, 'storage-cleanup')
  return ws
}

async function verifyCosContent(ws: RealWorkspace): Promise<void> {
  for (const workbench of WORKBENCHES) await assertReadableOriginal(ws, workbench, ws.assets[workbench])
  await assertReadableOriginal(ws, 'cy', ws.cySecondVersion)
  assert.deepEqual(ws.assets.cy.bytes, syntheticPng(152))
  assert.deepEqual(ws.cySecondVersion.bytes, syntheticPng(171))
}

async function verifyCosPermissions(
  env: QaLoadEnvironment,
  ws: RealWorkspace,
  inputs: CosInputs,
): Promise<void> {
  await assertViewerIsReadOnly(ws)
  await assertCrossScopeDenied(env, ws)
  await assertCloseAndRegrant(ws)
  await assertServiceOutputClean(env, [inputs.secretId, inputs.secretKey])
}

async function executeCosChecks(state: CosState, inputs: CosInputs): Promise<void> {
  const env = await startCosEnvironment(state, inputs)
  const ws = await prepareCosWorkspace(state, inputs, env)
  await verifyCosContent(ws)
  await verifyCosPermissions(env, ws, inputs)
  await assertReadyRegisteredVersions(env, state.namespaces, inputs.fileNames, 4)
  if (inputs.cleanupClient)
    state.cleanupRecords.push(
      await cleanupRegisteredObjects(env, inputs.cleanupClient, state.namespaces, inputs.fileNames),
    )
}

function mergeError(state: CosState, error: unknown): void {
  state.primaryError =
    state.primaryError === undefined ? error : new AggregateError([state.primaryError, error])
}

async function logRetainedObjects(state: CosState, inputs: CosInputs, env: QaLoadEnvironment) {
  const identity = env.context.manifest.identity
  const scope = {
    runId: inputs.runId,
    bucket: requiredEnv('PLATFORM_COS_BUCKET'),
    region: requiredEnv('PLATFORM_COS_REGION'),
    clientId: identity.primary.clientId,
    environment: identity.environment,
    tenantId: identity.tenantId,
    namespaces: state.namespaces,
    fileNames: inputs.fileNames,
  }
  const fixture = await storageCleanupFixture(env.runtimeDb, state.namespaces, inputs.fileNames)
  const manifest = retainedCosManifest(scope, fixture)
  console.log(
    'QA_SHARED_REAL_COS_RECORD ' +
      JSON.stringify({
        ...manifest,
        namespaces: state.namespaces.length,
        completed: state.primaryError === undefined,
      }),
  )
  if (state.primaryError === undefined) {
    assert.equal(manifest.versions, 4)
    assert.equal(manifest.objectKeys.length, 4)
  }
}

async function finalizeCosState(state: CosState, inputs: CosInputs): Promise<void> {
  if (state.env === undefined) return
  try {
    if (inputs.cleanupClient) {
      state.cleanupRecords.push(
        await cleanupRegisteredObjects(state.env, inputs.cleanupClient, state.namespaces, inputs.fileNames),
      )
    } else {
      await logRetainedObjects(state, inputs, state.env)
    }
  } catch (error) {
    mergeError(state, error)
  }
  await state.env.dispose().catch((error: unknown) => mergeError(state, error))
}

function assertCosCleanupRecords(records: readonly CleanupOutcome[]): void {
  assert.equal(records.length, 2)
  const first = records[0]!
  const residual = records[1]!
  assert.equal(first.versions, 4)
  assert.equal(first.objects, 4)
  assert.equal(first.cleanup.markedVersions, 4)
  assert.equal(first.cleanup.deletedVersions, 4)
  assert.equal(first.cleanup.deletedObjects, 4)
  assert.equal(first.cleanup.retained, 0)
  assert.equal(first.residualDisposals, 0)
  assert.equal(first.remainingLive, 0)
  assert.equal(residual.cleanup.deletedVersions, 0)
  assert.equal(residual.cleanup.deletedObjects, 0)
  assert.equal(residual.residualDisposals, 0)
  assert.equal(residual.remainingLive, 0)
}

function logCosRecord(inputs: CosInputs, records: readonly CleanupOutcome[]): void {
  const first = records[0]!
  const residual = records[1]!
  console.log(
    `QA_SHARED_REAL_COS_RECORD ${JSON.stringify({
      runId: inputs.runId,
      prefix: cosTestPrefix(inputs.runId),
      mode: 'delete',
      namespaces: WORKBENCHES.length,
      versions: first.versions,
      objects: first.objects,
      deletedObjects: first.cleanup.deletedObjects,
      residualObjects: residual.cleanup.deletedObjects,
      serviceLogSecrets: false,
    })}`,
  )
}

export async function runRealCosScenario(): Promise<void> {
  const inputs = createCosInputs()
  const state: CosState = { namespaces: [], cleanupRecords: [] }
  console.log(
    'QA_SHARED_REAL_COS_BATCH ' +
      JSON.stringify({
        prefix: cosTestPrefix(inputs.runId),
        mode: inputs.cleanupClient ? 'delete' : 'retain',
      }),
  )
  try {
    await executeCosChecks(state, inputs)
  } catch (error) {
    mergeError(state, error)
  } finally {
    await finalizeCosState(state, inputs)
  }
  if (state.primaryError !== undefined) throw state.primaryError
  if (!inputs.cleanupClient) return
  assertCosCleanupRecords(state.cleanupRecords)
  logCosRecord(inputs, state.cleanupRecords)
}
