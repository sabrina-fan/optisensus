import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { AccessError } from '../access-policy.js'
import { ensureTask, idempotencyKey, taskRequestKey, rowOf } from './task-keys.ts'
import { ScriptVideoError } from './errors.ts'
import type { ScriptVideoHttpScope, ScriptVideoRoute } from './http-support.ts'
import { ownerScopeOf } from './http-support.ts'
import {
  asModelError,
  CANCELLED,
  type ModelTaskError,
  RECEIPT_UNKNOWN,
  ScriptVideoModelService,
} from './model.service.ts'
import {
  confirmedCancellation,
  endsBatch,
  finishBoard,
  startBoard,
  stopRequested,
  taskState,
  withheld,
} from './stop.ts'
import type { RetryTasksInput } from './policy.ts'
import type { ScriptVideoStore, TaskPatch } from './store.ts'
import type {
  ScriptRow,
  ScriptSettings,
  ScriptVideoOwnerScope,
  ScriptVideoTaskRecord,
  ScriptVideoVersionRecord,
  TaskResult,
} from './types.ts'

const STORYBOARD_DEPENDENCY_CODE = 'SCRIPT_VIDEO_STORYBOARD_FAILED'

type TaskContext = {
  confirmation?: string
  batchKey: string
  route: ScriptVideoRoute
  scope: ScriptVideoHttpScope
  store: ScriptVideoStore
  version: ScriptVideoVersionRecord
  models: ScriptVideoModelService
}

type RunOutcome =
  | { ok: true; result: TaskResult; invocationId: string | undefined }
  | { ok: false; error: ModelTaskError }

export function assertTaskModels(settings: ScriptSettings): void {
  if (settings.aiStoryboard && settings.storyboardProfileKey === null) {
    throw new ScriptVideoError('SCRIPT_VIDEO_MODEL_REQUIRED', '开启 AI 分镜需要选择文本模型配置')
  }
  if (settings.autoGenerate && typeof settings.videoWorkflowRef === 'string') {
    throw new ScriptVideoError('SCRIPT_VIDEO_WORKFLOW_UNRESOLVED', '无法确认视频工作流版本')
  }
  if (settings.autoGenerate && settings.videoProfileKey === null) {
    throw new ScriptVideoError('SCRIPT_VIDEO_MODEL_REQUIRED', '开启自动生成需要选择视频模型配置')
  }
}

function ownerOf(context: TaskContext): ScriptVideoOwnerScope {
  return ownerScopeOf(context.scope)
}

function modelInput(context: TaskContext, task: ScriptVideoTaskRecord, row: ScriptRow) {
  return {
    route: context.route,
    scope: context.scope,
    // 旧任务只可能由 media.generate 受理，查单不能随当前目录切换用途。
    videoPurpose: task.result.videoPurpose ?? 'media.generate',
    invocationId: task.invocationId,
    shouldStop: () => stopRequested(context.store, task),
    recovering: task.errorCode === RECEIPT_UNKNOWN,
    profileKey: task.profileKey,
    idempotencyKey: idempotencyKey(context, task),
    row,
    settings: context.version.snapshot.settings,
    ...(context.confirmation && { confirmation: context.confirmation }),
  }
}
async function runModel(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
  row: ScriptRow,
  storyboard?: string,
  original?: NonNullable<Awaited<ReturnType<ScriptVideoModelService['resumeVideo']>>>,
): Promise<RunOutcome> {
  const input = modelInput(context, task, row)
  try {
    const result =
      task.kind === 'storyboard'
        ? await context.models.runStoryboard(input)
        : await context.models.runVideo({ ...input, storyboard }, original)
    return { ok: true, result, invocationId: result.invocationId }
  } catch (error) {
    if (error instanceof AccessError && context.confirmation) throw error
    return { ok: false, error: asModelError(error) }
  }
}

function successPatch(outcome: Extract<RunOutcome, { ok: true }>): TaskPatch {
  return {
    status: 'succeeded',
    result: outcome.result,
    invocationId: outcome.invocationId ?? null,
    errorCode: null,
    errorMessage: null,
  }
}

function failurePatch(outcome: Extract<RunOutcome, { ok: false }>, task: ScriptVideoTaskRecord): TaskPatch {
  if (outcome.error.code === CANCELLED) return confirmedCancellation(outcome.error.invocationId)
  return {
    status: 'failed',
    result: task.result.videoPurpose ? { videoPurpose: task.result.videoPurpose } : {},
    invocationId: outcome.error.invocationId ?? null,
    errorCode: outcome.error.code,
    errorMessage: outcome.error.message,
  }
}

async function executeStoryboard(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
): Promise<ScriptVideoTaskRecord | null> {
  const row = rowOf(context.version, task.itemKey)
  if (!row) return task
  const active = await startBoard(context.store, task)
  if (!active) return null
  const outcome = await runModel(context, active, row)
  return finishBoard(context.store, active, outcome.ok ? successPatch(outcome) : failurePatch(outcome, task))
}

async function storyboardOf(context: TaskContext, task: ScriptVideoTaskRecord): Promise<string | undefined> {
  if (!context.version.snapshot.settings.aiStoryboard) return undefined
  const storyboard = await context.store.findTask(
    ownerOf(context),
    context.version.copyId,
    context.version.version,
    'storyboard',
    task.itemKey,
  )
  return storyboard?.status === 'succeeded' ? storyboard.result.promptText?.trim() : undefined
}

async function executeVideo(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
): Promise<ScriptVideoTaskRecord | null> {
  const row = rowOf(context.version, task.itemKey)
  if (!row) return task
  const storyboard = await storyboardOf(context, task)
  if (context.version.snapshot.settings.aiStoryboard && !storyboard) {
    return context.store.updateTask(
      ownerOf(context),
      task.id,
      {
        status: 'failed',
        result: {},
        invocationId: null,
        errorCode: STORYBOARD_DEPENDENCY_CODE,
        errorMessage: 'AI 分镜未完成，无法生成视频',
      },
      task,
    )
  }
  if (
    context.version.snapshot.settings.videoWorkflowRef === null &&
    !context.confirmation &&
    task.errorCode !== RECEIPT_UNKNOWN
  ) {
    try {
      const { purpose } = await context.models.ordinaryVideo({
        ...modelInput(context, task, row),
        storyboard,
      })
      return context.store.updateTask(
        ownerOf(context),
        task.id,
        {
          status: 'pending',
          result: { ...task.result, videoPurpose: purpose },
        },
        task,
      )
    } catch (error) {
      const failure = asModelError(error)
      return context.store.updateTask(
        ownerOf(context),
        task.id,
        failurePatch({ ok: false, error: failure }, task),
        task,
      )
    }
  }
  const outcome = await runModel(context, task, row, storyboard)
  return context.store.updateTask(
    ownerOf(context),
    task.id,
    outcome.ok ? successPatch(outcome) : failurePatch(outcome, task),
    task,
  )
}

async function runExisting(context: TaskContext, tasks: readonly ScriptVideoTaskRecord[]) {
  const succeeded = new Set<string>()
  let stopped = false
  for (const task of tasks) {
    if (taskState(task) !== 'pending') continue
    if (stopped) {
      await context.store.updateTask(ownerOf(context), task.id, withheld(task), task)
      continue
    }
    const completed =
      task.kind === 'storyboard' ? await executeStoryboard(context, task) : await executeVideo(context, task)
    if (completed?.status === 'succeeded') succeeded.add(task.itemKey)
    stopped = endsBatch(completed)
  }
  return stopped ? null : succeeded
}

async function prepareRetryTask(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
  profileKey: string,
): Promise<ScriptVideoTaskRecord | null> {
  if (task.errorCode === RECEIPT_UNKNOWN) {
    return context.store.updateTask(
      ownerOf(context),
      task.id,
      { status: 'pending', result: { ...task.result, batchKey: context.batchKey } },
      task,
    )
  }
  const attempt = task.attempt + 1
  const owner = ownerOf(context)
  const requestKey = taskRequestKey(owner, {
    copyId: task.copyId,
    version: task.version,
    kind: task.kind,
    itemKey: task.itemKey,
    attempt,
  })
  return context.store.updateTask(
    owner,
    task.id,
    {
      status: 'pending',
      attempt,
      profileKey,
      requestKey,
      result: { batchKey: context.batchKey },
      invocationId: null,
      errorCode: null,
      errorMessage: null,
    },
    task,
  )
}

function championProfile(
  task: ScriptVideoTaskRecord,
  settings: ScriptSettings,
  input: RetryTasksInput,
): string | null {
  if (task.kind === 'storyboard') return input.storyboardProfileKey ?? settings.storyboardProfileKey
  return input.videoProfileKey ?? settings.videoProfileKey
}

function matchesFilter(task: ScriptVideoTaskRecord, input: RetryTasksInput): boolean {
  if (input.kind !== undefined && task.kind !== input.kind) return false
  if (input.itemKey !== undefined && task.itemKey !== input.itemKey) return false
  return task.status === 'failed'
}

async function claimDependentVideos(
  context: TaskContext,
  all: ScriptVideoTaskRecord[],
  succeeded: Set<string>,
): Promise<ScriptVideoTaskRecord[]> {
  const { autoGenerate, videoProfileKey } = context.version.snapshot.settings
  if (!autoGenerate || videoProfileKey === null) return []
  const videos: ScriptVideoTaskRecord[] = []
  for (const task of all) {
    if (task.kind !== 'video' || task.status !== 'failed' || !succeeded.has(task.itemKey)) continue
    const claimed = await prepareRetryTask(context, task, videoProfileKey)
    if (claimed) videos.push(claimed)
  }
  return videos
}

async function decisionTask(context: TaskContext, taskId: string) {
  const { store, scope, version } = context
  const tasks = await store.listTasks(ownerOf(context), version.copyId, version.version)
  const task = tasks.find((t) => t.id === taskId && t.kind === 'video' && t.createdByUserId === scope.userId)
  const row = task && rowOf(version, task.itemKey)
  if (!task || !row || version.snapshot.settings.videoWorkflowRef !== null)
    throw new ScriptVideoError('SCRIPT_VIDEO_INVALID_INPUT', '请选择本人的普通视频任务')
  if (task.status !== 'succeeded' && (taskState(task) !== 'pending' || task.errorCode))
    throw new ScriptVideoError('SCRIPT_VIDEO_TASK_NOT_RETRYABLE', '当前任务不可提交')
  return { task, row }
}
@Injectable()
export class ScriptVideoTasksService {
  constructor(@Inject(ScriptVideoModelService) private readonly models: ScriptVideoModelService) {}

  async runInitial(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    store: ScriptVideoStore,
    version: ScriptVideoVersionRecord,
    batchKey: string = randomUUID(),
  ): Promise<void> {
    const settings = version.snapshot.settings
    const context: TaskContext = { batchKey, route, scope, store, version, models: this.models }
    const prepared: ScriptVideoTaskRecord[] = []
    if (settings.aiStoryboard && settings.storyboardProfileKey !== null) {
      for (const row of version.snapshot.rows) {
        prepared.push(await ensureTask(context, row, 'storyboard', settings.storyboardProfileKey))
      }
    }
    if (settings.autoGenerate && settings.videoProfileKey !== null) {
      for (const row of version.snapshot.rows) {
        prepared.push(await ensureTask(context, row, 'video', settings.videoProfileKey))
      }
    }
    await runExisting(context, prepared)
  }

  async videoDecision(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    store: ScriptVideoStore,
    version: ScriptVideoVersionRecord,
    { taskId, confirmation }: { taskId: string; confirmation: string | undefined },
  ) {
    const context: TaskContext = {
      route,
      scope,
      store,
      version,
      models: this.models,
      batchKey: taskId,
      ...(confirmation === undefined ? {} : { confirmation }),
    }
    const { task, row } = await decisionTask(context, taskId)
    if (task.status === 'succeeded') return
    const storyboard = await storyboardOf(context, task)
    if (version.snapshot.settings.aiStoryboard && !storyboard)
      throw new ScriptVideoError('SCRIPT_VIDEO_TASK_NOT_RETRYABLE', '请等待分镜完成')
    if (confirmation) {
      await executeVideo(context, task)
      return
    }
    const input = modelInput(context, task, row)
    const original = await this.models.resumeVideo(input)
    if (!original) return this.models.quoteVideo({ ...input, storyboard })
    const outcome = await runModel(context, task, row, storyboard, original)
    await store.updateTask(
      ownerOf(context),
      task.id,
      outcome.ok ? successPatch(outcome) : failurePatch(outcome, task),
      task,
    )
    return undefined
  }

  async retryFailed(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    store: ScriptVideoStore,
    version: ScriptVideoVersionRecord,
    input: RetryTasksInput,
  ): Promise<void> {
    assertTaskModels(version.snapshot.settings)
    const batchKey = input.requestKey ?? randomUUID()
    const context: TaskContext = { batchKey, route, scope, store, version, models: this.models }
    await this.retryWithContext(context, version, input)
  }

  private async retryWithContext(
    context: TaskContext,
    version: ScriptVideoVersionRecord,
    input: RetryTasksInput,
  ): Promise<void> {
    const owner = ownerOf(context)
    const all = await context.store.listTasks(owner, version.copyId, version.version)
    const selected = all.filter((task) => matchesFilter(task, input))
    if (selected.some((task) => task.errorCode !== RECEIPT_UNKNOWN)) {
      await context.models.checkWorkflow(context.route, version.snapshot, input.videoProfileKey)
    }
    const profiles = new Map<string, string>()
    for (const task of selected) {
      const profileKey = championProfile(task, version.snapshot.settings, input)
      if (profileKey === null) {
        throw new ScriptVideoError('SCRIPT_VIDEO_MODEL_REQUIRED', '重试需要选择模型配置')
      }
      profiles.set(task.id, profileKey)
    }
    const prepared: ScriptVideoTaskRecord[] = []
    for (const task of selected) {
      const claimed = await prepareRetryTask(context, task, profiles.get(task.id)!)
      if (claimed) prepared.push(claimed)
    }
    if (prepared.length === 0) {
      throw new ScriptVideoError('SCRIPT_VIDEO_TASK_NOT_RETRYABLE', '当前任务没有可重试的失败项')
    }
    const boards = prepared.filter((task) => task.kind === 'storyboard')
    const videos = prepared.filter((task) => task.kind === 'video')
    const succeeded = await runExisting(context, [...boards, ...videos])
    if (input.kind === 'storyboard' && succeeded) {
      await runExisting(context, await claimDependentVideos(context, all, succeeded))
    }
  }
}
