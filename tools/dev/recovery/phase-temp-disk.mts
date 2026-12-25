import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { getDraft, getTask } from './business.mts'
import { loginBusiness, scopeForProject, waitForBusinessReady } from './api-helpers.mts'
import { startTopologyServices, stopTopologyServices } from './context.mts'
import { countFilesRecursive, pathExists } from './files.mts'
import { readinessEnvelope, readinessInner } from './frame-helpers.mts'
import { providerReadVersionBytes } from './provider.mts'
import { addTimeline, check, type DrillState } from './state.mts'
import { recordOf } from './values.mts'

type TempContext = {
  readonly workspace: string
  readonly tempDirs: readonly string[]
  readonly markerBefore: readonly { readonly dir: string; readonly files: number }[]
  readonly storageBefore: number
}

async function prepareTempMarkers(state: DrillState): Promise<TempContext> {
  const workspace = state.env.activeWorkspace
  const tempDirs = ['worker-work', 'preview-cache'].map((name) => resolve(workspace, name))
  const markerBefore = []
  for (const dir of tempDirs) {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'qa-rec-temp-marker.txt'), 'ephemeral-temp-disk\n', 'utf8')
    markerBefore.push({
      dir: dir.slice(state.env.runRoot.length + 1),
      files: await countFilesRecursive(dir),
    })
  }
  const storageBefore = await countFilesRecursive(state.env.storageRoot)
  const secretsPath = resolve(state.env.workspaceA, 'runtime/secrets.json')
  check(
    state,
    '临时盘丢失前正式对象存储与运行密钥存在',
    storageBefore > 0 && (await pathExists(secretsPath)),
    `storageFiles=${storageBefore}`,
  )
  return { workspace, tempDirs, markerBefore, storageBefore }
}

async function deleteTempDirs(state: DrillState, context: TempContext): Promise<void> {
  const stopped = await stopTopologyServices(state.env)
  addTimeline(state, 'temp-disk', 'services_stopped_for_temp_loss', {
    stopped: stopped.map((entry) => ({ name: entry.name, stopped: entry.stopped })),
  })
  for (const dir of context.tempDirs) await rm(dir, { recursive: true, force: true })
  const missing = []
  for (const dir of context.tempDirs) missing.push(!(await pathExists(dir)))
  const secretsPath = resolve(state.env.workspaceA, 'runtime/secrets.json')
  check(
    state,
    '临时工作目录与预览缓存目录已删除',
    missing.every(Boolean) && (await pathExists(secretsPath)),
    `deleted=${JSON.stringify(missing)}`,
  )
}

async function recreateTempDirs(
  state: DrillState,
  context: TempContext,
): Promise<readonly { readonly dir: string; readonly exists: boolean; readonly markerExists: boolean }[]> {
  const running = await startTopologyServices(state.env)
  addTimeline(state, 'temp-disk', 'services_started_after_temp_loss', { pids: running.pids })
  await loginBusiness(state)
  const ready = await waitForBusinessReady(state, 15_000)
  check(state, '临时盘丢失恢复后业务 /ready 200', ready.status === 200, `status=${ready.status}`)
  const recreated = []
  for (const dir of context.tempDirs) {
    recreated.push({
      dir: dir.slice(state.env.runRoot.length + 1),
      exists: await pathExists(dir),
      markerExists: await pathExists(join(dir, 'qa-rec-temp-marker.txt')),
    })
  }
  check(
    state,
    '临时工作目录与预览缓存目录重建且不含旧标记',
    recreated.every((entry) => entry.exists && !entry.markerExists),
    JSON.stringify(recreated),
  )
  return recreated
}

async function verifyTempLossReadiness(state: DrillState): Promise<void> {
  const readiness = await readinessEnvelope(state, {
    kind: 'version',
    assetId: state.source.assetId,
    versionId: state.source.v2.versionId,
    mapping: state.mapping,
    requestPoint: state.requestPoint,
  })
  check(
    state,
    '临时盘丢失后重新探测源素材仍可定位',
    readinessInner(readiness).state === 'locatable',
    JSON.stringify(readinessInner(readiness)).slice(0, 300),
  )
}

async function verifyTempLossObjects(state: DrillState): Promise<void> {
  const outputBytes = await providerReadVersionBytes(state.env, state.caller, state.ids.outputVersionJ1 ?? '')
  check(
    state,
    '临时盘丢失后正式输出对象仍可读',
    outputBytes.status === 200 && outputBytes.sha256 === state.media.outputJpeg.sha256,
    `status=${outputBytes.status}`,
  )
  const sourceBytes = await providerReadVersionBytes(state.env, state.caller, state.source.v2.versionId)
  check(
    state,
    '临时盘丢失后正式源对象仍可读',
    sourceBytes.status === 200 && sourceBytes.sha256 === state.source.v2.sha256,
    `status=${sourceBytes.status}`,
  )
}

async function verifyTempLossHistory(state: DrillState): Promise<void> {
  const d2 = await getDraft(scopeForProject(state, state.ids.project2 ?? ''), state.ids.draftPending ?? '')
  const approveTask = recordOf((await getTask(state.biz, state.ids.taskApprove ?? '')).task)
  check(
    state,
    '临时盘丢失后草稿与待审批任务保持可回查',
    recordOf(d2.draft)?.status === 'published' && approveTask?.status === 'awaiting_approval',
    `draft=${String(recordOf(d2.draft)?.status)} approve=${String(approveTask?.status)}`,
  )
}

export async function phaseTempDiskLoss(state: DrillState): Promise<void> {
  const context = await prepareTempMarkers(state)
  await deleteTempDirs(state, context)
  const recreated = await recreateTempDirs(state, context)
  await verifyTempLossReadiness(state)
  await verifyTempLossObjects(state)
  await verifyTempLossHistory(state)
  const storageAfter = await countFilesRecursive(state.env.storageRoot)
  state.phases.tempDiskLoss = {
    status: 'ok',
    tempDirsBefore: context.markerBefore,
    storageFilesBefore: context.storageBefore,
    storageFilesAfter: storageAfter,
    recreated,
    storagePreserved: storageAfter >= context.storageBefore,
  }
}
