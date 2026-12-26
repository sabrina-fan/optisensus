import { resolve } from 'node:path'
import type { JsonRecord } from '../integration/safety.mts'
import { objectPathBySha, pathExists } from './files.mts'
import { generateSyntheticJpeg } from './media-fixtures.mts'
import {
  createCompletedWriteVersion,
  providerReadVersionBytes,
  providerVersion,
  releaseHold,
  runStorageCleanup,
  storageAdminTokenInput,
  storageTokenInput,
} from './provider.mts'
import { check, type DrillState } from './state.mts'
import { stringOf } from './values.mts'

type VersionResult = { readonly version?: Record<string, unknown> }
type ReadBytesResult = Awaited<ReturnType<typeof providerReadVersionBytes>>

type TempContext = {
  readonly tempNoHoldId: string
  readonly tempHeldId: string
  readonly tempAPath: string | undefined
  readonly tempBPath: string | undefined
}

type HoldContext = TempContext & {
  readonly formalVersionIds: readonly string[]
  readonly formalOutputPath: string | undefined
  readonly formalSourcePath: string | undefined
}

function statusOf(result: VersionResult): string | undefined {
  return stringOf(result.version?.status)
}

function tempCreatedOk(noHoldId: string, heldId: string, holdStatus: number | undefined): boolean {
  return noHoldId.length > 0 && heldId.length > 0 && (holdStatus === 200 || holdStatus === 201)
}

async function createTempObjects(state: DrillState): Promise<TempContext> {
  const mediaDir = resolve(state.env.runRoot, 'media')
  const tempA = await generateSyntheticJpeg(mediaDir, 'temp-a', 'green')
  const tempB = await generateSyntheticJpeg(mediaDir, 'temp-b', 'yellow')
  const storage = storageTokenInput(state.env, state.caller)
  const tempNoHold = await createCompletedWriteVersion(storage, tempA.bytes, {
    contentType: 'image/jpeg',
    retentionClass: 'temp',
    fileName: tempA.fileName,
  })
  const tempHeld = await createCompletedWriteVersion(storage, tempB.bytes, {
    contentType: 'image/jpeg',
    retentionClass: 'temp',
    fileName: tempB.fileName,
    holdHolderId: 'qa-rec-temp-hold',
  })
  check(
    state,
    '创建无持有/有持有临时对象用于清理核对',
    tempCreatedOk(tempNoHold.versionId, tempHeld.versionId, tempHeld.holdStatus),
    `holdStatus=${String(tempHeld.holdStatus)}`,
  )
  return {
    tempNoHoldId: tempNoHold.versionId,
    tempHeldId: tempHeld.versionId,
    tempAPath: await objectPathBySha(state, tempA.sha256),
    tempBPath: await objectPathBySha(state, tempB.sha256),
  }
}

async function filesExist(paths: readonly (string | undefined)[]): Promise<boolean> {
  for (const path of paths) {
    if (!(await pathExists(path ?? ''))) return false
  }
  return true
}

async function verifyFormalBeforeCleanup(state: DrillState, temp: TempContext): Promise<HoldContext> {
  const formalVersionIds = [
    state.source.v1.versionId,
    state.source.v2.versionId,
    state.ids.outputVersionJ1 ?? '',
  ]
  const formalBefore = await Promise.all(
    formalVersionIds.map((versionId) => providerVersion(state.env, state.caller, versionId)),
  )
  const formalReady = formalBefore.every((entry) => entry.version?.status === 'ready')
  const formalOutputPath = await objectPathBySha(state, state.media.outputJpeg.sha256)
  const formalSourcePath = await objectPathBySha(state, state.source.v2.sha256)
  const context: HoldContext = {
    ...temp,
    formalVersionIds,
    formalOutputPath,
    formalSourcePath,
  }
  const filesOk = await filesExist([temp.tempAPath, temp.tempBPath, formalOutputPath, formalSourcePath])
  check(state, '清理前正式版本 ready 且对象文件存在', formalReady && filesOk, `formalReady=${formalReady}`)
  return context
}

function firstCleanupKept(
  tempNoHoldStatus: string | undefined,
  tempHeldStatus: string | undefined,
  formalStatuses: readonly (string | undefined)[],
): boolean {
  return (
    tempNoHoldStatus === 'deleted' &&
    tempHeldStatus === 'ready' &&
    formalStatuses.every((status) => status === 'ready')
  )
}

async function verifyFirstCleanup(state: DrillState, context: HoldContext) {
  const cleanup1 = await runStorageCleanup(storageAdminTokenInput(state.env, state.caller), 'all')
  const tempNoHoldAfter = await providerVersion(state.env, state.caller, context.tempNoHoldId)
  const tempHeldAfter = await providerVersion(state.env, state.caller, context.tempHeldId)
  const formalAfter = await Promise.all(
    context.formalVersionIds.map((versionId) => providerVersion(state.env, state.caller, versionId)),
  )
  const kept = firstCleanupKept(statusOf(tempNoHoldAfter), statusOf(tempHeldAfter), formalAfter.map(statusOf))
  const filesOk = await filesExist([context.tempBPath, context.formalOutputPath, context.formalSourcePath])
  const tempRemoved = !(await pathExists(context.tempAPath ?? ''))
  check(
    state,
    '清理删除无持有临时对象但保留持有临时对象与正式对象',
    kept && tempRemoved && filesOk,
    `tempNoHold=${String(statusOf(tempNoHoldAfter))} tempHeld=${String(statusOf(tempHeldAfter))} formal=${formalAfter.map(statusOf).join(',')}`,
  )
  return { cleanup1, tempNoHoldAfter, tempHeldAfter, formalAfter }
}

function secondCleanupKept(
  tempHeldStatus: string | undefined,
  formalStatuses: readonly (string | undefined)[],
  bytesOk: boolean,
): boolean {
  return tempHeldStatus === 'deleted' && formalStatuses.every((status) => status === 'ready') && bytesOk
}

function finalBytesOk(
  state: DrillState,
  formalBytes: ReadBytesResult,
  sourceBytes: ReadBytesResult,
): boolean {
  return (
    formalBytes.status === 200 &&
    formalBytes.sha256 === state.media.outputJpeg.sha256 &&
    sourceBytes.status === 200 &&
    sourceBytes.sha256 === state.source.v2.sha256
  )
}

async function verifySecondCleanup(state: DrillState, context: HoldContext) {
  const release = await releaseHold(
    storageTokenInput(state.env, state.caller),
    context.tempHeldId,
    'qa-rec-temp-hold',
  )
  check(state, '释放临时对象持有成功', release.status === 200, `status=${release.status}`)
  const cleanup2 = await runStorageCleanup(storageAdminTokenInput(state.env, state.caller), 'all')
  const tempHeldAfter2 = await providerVersion(state.env, state.caller, context.tempHeldId)
  const formalAfter2 = await Promise.all(
    context.formalVersionIds.map((versionId) => providerVersion(state.env, state.caller, versionId)),
  )
  const formalBytes = await providerReadVersionBytes(state.env, state.caller, state.ids.outputVersionJ1 ?? '')
  const sourceBytes = await providerReadVersionBytes(state.env, state.caller, state.source.v2.versionId)
  const bytesOk = finalBytesOk(state, formalBytes, sourceBytes)
  const filesOk = await filesExist([context.formalOutputPath, context.formalSourcePath])
  const tempRemoved = !(await pathExists(context.tempBPath ?? ''))
  const preserved = secondCleanupKept(statusOf(tempHeldAfter2), formalAfter2.map(statusOf), bytesOk)
  check(
    state,
    '释放持有后清理删除临时对象且不误删正式对象',
    preserved && tempRemoved && filesOk,
    `tempHeld=${String(statusOf(tempHeldAfter2))} formal=${formalAfter2.map(statusOf).join(',')}`,
  )
  return { cleanup2, tempHeldAfter2, formalAfter2, formalBytes, sourceBytes }
}

type CleanupRecord = {
  status: string
  formalVersionIds: readonly string[]
  tempNoHold: { versionId: string; afterCleanup1: string; objectRemoved: boolean }
  tempHeld: {
    versionId: string
    afterCleanup1: string
    afterReleaseCleanup2: string
    objectRemovedAfterRelease: boolean
  }
  formalRetained: {
    afterCleanup1: string[]
    afterCleanup2: string[]
    outputShaMatches: boolean
    sourceShaMatches: boolean
  }
  cleanup1: JsonRecord
  cleanup2: JsonRecord
}

function cleanupRecord(
  context: HoldContext,
  first: Awaited<ReturnType<typeof verifyFirstCleanup>>,
  second: Awaited<ReturnType<typeof verifySecondCleanup>>,
  state: DrillState,
  removed: { readonly tempA: boolean; readonly tempB: boolean },
): CleanupRecord {
  return {
    status: 'ok',
    formalVersionIds: context.formalVersionIds,
    tempNoHold: {
      versionId: context.tempNoHoldId,
      afterCleanup1: statusOf(first.tempNoHoldAfter) ?? '',
      objectRemoved: removed.tempA,
    },
    tempHeld: {
      versionId: context.tempHeldId,
      afterCleanup1: statusOf(first.tempHeldAfter) ?? '',
      afterReleaseCleanup2: statusOf(second.tempHeldAfter2) ?? '',
      objectRemovedAfterRelease: removed.tempB,
    },
    formalRetained: {
      afterCleanup1: first.formalAfter.map((entry) => statusOf(entry) ?? ''),
      afterCleanup2: second.formalAfter2.map((entry) => statusOf(entry) ?? ''),
      outputShaMatches: second.formalBytes.sha256 === state.media.outputJpeg.sha256,
      sourceShaMatches: second.sourceBytes.sha256 === state.source.v2.sha256,
    },
    cleanup1: first.cleanup1,
    cleanup2: second.cleanup2,
  }
}

export async function runCleanupHoldsScenario(state: DrillState): Promise<JsonRecord> {
  const temp = await createTempObjects(state)
  const context = await verifyFormalBeforeCleanup(state, temp)
  const first = await verifyFirstCleanup(state, context)
  const second = await verifySecondCleanup(state, context)
  return cleanupRecord(context, first, second, state, {
    tempA: !(await pathExists(context.tempAPath ?? '')),
    tempB: !(await pathExists(context.tempBPath ?? '')),
  })
}
