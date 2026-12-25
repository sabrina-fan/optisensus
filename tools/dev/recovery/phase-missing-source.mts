import { rename, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { JsonRecord } from '../integration/safety.mts'
import { uploadSyntheticVideo } from './api-helpers.mts'
import { createFrameJob, listTasks, usageSummary } from './business.mts'
import { objectPathBySha, pathExists } from './files.mts'
import {
  mappingFromProbe,
  probeSource,
  readinessEnvelope,
  readinessInner,
  sourceFrameBody,
} from './frame-helpers.mts'
import { addTimeline, check, type DrillState } from './state.mts'
import { errorCodeOfBusiness, numberOf, recordOf, recordsOf, stringOf } from './values.mts'

type MissingSource = {
  readonly uploaded: Awaited<ReturnType<typeof uploadSyntheticVideo>>
  readonly assetId: string
  readonly mapping: ReturnType<typeof mappingFromProbe>
  readonly point: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  readonly displayWidth: number
  readonly displayHeight: number
}

async function uploadMissingSource(state: DrillState): Promise<MissingSource> {
  const uploaded = await uploadSyntheticVideo(state, state.media.clipMissing, '缺失对象演练素材')
  const assetId = String(uploaded.asset.id)
  addTimeline(state, 'missing-object', 'missing_source_uploaded', {
    assetId,
    versionId: uploaded.versionId,
  })
  const probe = await probeSource(state, assetId, uploaded.versionId)
  const mapping = mappingFromProbe(probe.probe)
  return {
    uploaded,
    assetId,
    mapping,
    point: {
      pts: mapping.frameStartPts,
      timeBaseNumerator: mapping.timeBaseNumerator,
      timeBaseDenominator: mapping.timeBaseDenominator,
    },
    displayWidth: Number(probe.display.displayWidth),
    displayHeight: Number(probe.display.displayHeight),
  }
}

async function removeSourceObject(state: DrillState): Promise<{
  readonly objectPath: string
  readonly backupPath: string
}> {
  const objectPath = await objectPathBySha(state, state.media.clipMissing.sha256)
  check(state, '缺失对象演练源对象文件可定位', objectPath !== undefined)
  const backupPath = resolve(state.env.runRoot, `quarantine-${state.media.clipMissing.sha256}.mp4`)
  await rename(objectPath!, backupPath)
  const casCacheRoot = resolve(state.env.activeWorkspace, 'worker-work', '.platform-cas-cache')
  const casCacheExisted = await pathExists(casCacheRoot)
  await rm(casCacheRoot, { recursive: true, force: true })
  check(
    state,
    '清除媒体工作器临时读缓存以模拟缓存未命中',
    casCacheExisted && !(await pathExists(casCacheRoot)),
  )
  addTimeline(state, 'missing-object', 'source_object_removed', {
    backupName: `quarantine-${state.media.clipMissing.sha256}.mp4`,
    casCacheExisted,
  })
  return { objectPath: objectPath!, backupPath }
}

function readinessBody(state: DrillState, source: MissingSource): JsonRecord {
  return {
    kind: 'version',
    assetId: source.assetId,
    versionId: source.uploaded.versionId,
    mapping: source.mapping,
    requestPoint: source.point,
  }
}

async function verifyMissingReadiness(state: DrillState, source: MissingSource): Promise<JsonRecord> {
  const envelope = await readinessEnvelope(state, readinessBody(state, source))
  const inner = readinessInner(envelope)
  check(
    state,
    '源对象物理缺失时就绪核对不可定位',
    inner.state !== 'locatable',
    JSON.stringify(inner).slice(0, 300),
  )
  return inner
}

function reservationsOf(summary: JsonRecord): number {
  return numberOf(recordOf(summary.counts)?.reservations) ?? 0
}

async function verifyMissingCreateRejected(
  state: DrillState,
  source: MissingSource,
): Promise<{
  readonly create: Awaited<ReturnType<typeof createFrameJob>>
  readonly tasksBefore: number
  readonly tasksAfter: number
  readonly reservationsBefore: number
  readonly reservationsAfter: number
}> {
  const intentKey = `qa-rec-missing-source-${state.env.runId}`
  const body = await sourceFrameBody({
    state,
    intentKey,
    uploaded: source.uploaded,
    width: source.displayWidth,
    height: source.displayHeight,
    mapping: source.mapping,
    requestPoint: source.point,
  })
  const tasksBefore = recordsOf((await listTasks(state.biz)).tasks).length
  const reservationsBefore = reservationsOf(await usageSummary(state.biz, ''))
  const create = await createFrameJob(state.biz, body)
  check(
    state,
    '源对象缺失时创建取帧任务被拒绝且不分配任务',
    create.status === 409 && errorCodeOfBusiness(create) === 'SOURCE_NOT_READY',
    `status=${create.status} code=${errorCodeOfBusiness(create) ?? ''}`,
  )
  const tasksAfterRecords = recordsOf((await listTasks(state.biz)).tasks)
  const reservationsAfter = reservationsOf(await usageSummary(state.biz, ''))
  const noTask = !tasksAfterRecords.some((task) => stringOf(task.intentKey) === intentKey)
  const unchanged =
    tasksAfterRecords.length === tasksBefore && noTask && reservationsAfter === reservationsBefore
  check(
    state,
    '源对象缺失失败不落任务也不产生预算预留',
    unchanged,
    `tasks=${tasksBefore}->${tasksAfterRecords.length} reservations=${reservationsBefore}->${reservationsAfter}`,
  )
  return {
    create,
    tasksBefore,
    tasksAfter: tasksAfterRecords.length,
    reservationsBefore,
    reservationsAfter,
  }
}

async function restoreSourceObject(
  state: DrillState,
  source: MissingSource,
  paths: { readonly objectPath: string; readonly backupPath: string },
): Promise<string | null> {
  await rename(paths.backupPath, paths.objectPath)
  const readiness = await readinessEnvelope(state, readinessBody(state, source))
  const inner = readinessInner(readiness)
  check(
    state,
    '恢复源对象文件后就绪核对重新可定位',
    inner.state === 'locatable',
    JSON.stringify(inner).slice(0, 300),
  )
  addTimeline(state, 'missing-object', 'source_object_restored', { assetId: source.assetId })
  return stringOf(inner.state) ?? null
}

export async function runMissingSourceScenario(state: DrillState): Promise<JsonRecord> {
  const source = await uploadMissingSource(state)
  const paths = await removeSourceObject(state)
  const inner = await verifyMissingReadiness(state, source)
  const createResult = await verifyMissingCreateRejected(state, source)
  const restoredState = await restoreSourceObject(state, source, paths)
  return {
    assetId: source.assetId,
    readinessState: stringOf(inner.state) ?? null,
    readinessReason: stringOf(inner.reason) ?? null,
    createStatus: createResult.create.status,
    createCode: errorCodeOfBusiness(createResult.create) ?? null,
    tasksUnchanged: createResult.tasksAfter === createResult.tasksBefore,
    reservationsUnchanged: createResult.reservationsAfter === createResult.reservationsBefore,
    restoredState,
  }
}
