import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { isUniqueViolation } from '../delivery-failures.js'
import { digestOf } from './canonical.ts'
import { ScriptVideoError } from './errors.ts'
import type { ScriptVideoHttpScope, ScriptVideoRoute } from './http-support.ts'
import { ownerScopeOf } from './http-support.ts'
import { ModelTaskError, ScriptVideoModelService } from './model.service.ts'
import type { RetryTasksInput } from './policy.ts'
import type { ScriptVideoStore, TaskPatch } from './store.ts'
import type {
  ScriptRow,
  ScriptSettings,
  ScriptTaskKind,
  ScriptVideoOwnerScope,
  ScriptVideoTaskRecord,
  ScriptVideoVersionRecord,
  TaskResult,
} from './types.ts'

const STORYBOARD_DEPENDENCY_CODE = 'SCRIPT_VIDEO_STORYBOARD_FAILED'

type TaskContext = {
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
  if (settings.autoGenerate && settings.videoProfileKey === null) {
    throw new ScriptVideoError('SCRIPT_VIDEO_MODEL_REQUIRED', '开启自动生成需要选择视频模型配置')
  }
}

function ownerOf(context: TaskContext): ScriptVideoOwnerScope {
  return ownerScopeOf(context.scope)
}

function idempotencyKey(context: TaskContext, task: ScriptVideoTaskRecord): string {
  const digest = digestOf({
    workspaceId: context.scope.workspaceId,
    ownerNamespace: context.scope.ownerNamespace,
    projectId: context.scope.projectId,
    ownerUserId: context.scope.userId,
    copyId: task.copyId,
    version: task.version,
    kind: task.kind,
    itemKey: task.itemKey,
    attempt: task.attempt,
    profileKey: task.profileKey,
  })
  return `sv-${digest.slice(0, 60)}`
}

function taskRequestKey(
  scope: ScriptVideoOwnerScope,
  input: { copyId: string; version: number; kind: ScriptTaskKind; itemKey: string; attempt: number },
): string {
  return `svq-${digestOf({ ...scope, ...input }).slice(0, 60)}`
}

function rowOf(version: ScriptVideoVersionRecord, itemKey: string): ScriptRow | undefined {
  return version.snapshot.rows.find((row) => row.itemKey === itemKey)
}

function newTask(
  context: TaskContext,
  row: ScriptRow,
  kind: ScriptTaskKind,
  profileKey: string,
  attempt: number,
): ScriptVideoTaskRecord {
  const now = new Date().toISOString()
  const owner = ownerOf(context)
  return {
    id: `svt_${randomUUID()}`,
    scope: owner,
    copyId: context.version.copyId,
    version: context.version.version,
    kind,
    itemKey: row.itemKey,
    status: 'pending',
    attempt,
    profileKey,
    requestKey: taskRequestKey(owner, {
      copyId: context.version.copyId,
      version: context.version.version,
      kind,
      itemKey: row.itemKey,
      attempt,
    }),
    invocationId: null,
    result: {},
    errorCode: null,
    errorMessage: null,
    createdByUserId: context.scope.userId,
    createdAt: now,
    updatedAt: now,
  }
}

async function ensureTask(
  context: TaskContext,
  row: ScriptRow,
  kind: ScriptTaskKind,
  profileKey: string,
): Promise<ScriptVideoTaskRecord> {
  const existing = await context.store.findTask(
    ownerOf(context),
    context.version.copyId,
    context.version.version,
    kind,
    row.itemKey,
  )
  if (existing) return existing
  const record = newTask(context, row, kind, profileKey, 1)
  try {
    return await context.store.createTask(record)
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const raced = await context.store.findTask(
      ownerOf(context),
      context.version.copyId,
      context.version.version,
      kind,
      row.itemKey,
    )
    if (!raced) throw error
    return raced
  }
}

async function runStoryboardCall(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
  row: ScriptRow,
): Promise<RunOutcome> {
  const models = context.models
  try {
    const result = await models.runStoryboard({
      route: context.route,
      profileKey: task.profileKey,
      idempotencyKey: idempotencyKey(context, task),
      row,
      settings: context.version.snapshot.settings,
    })
    return { ok: true, result, invocationId: result.invocationId }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof ModelTaskError
          ? error
          : new ModelTaskError('SCRIPT_VIDEO_TASK_FAILED', 'AI 分镜失败'),
    }
  }
}

async function runVideoCall(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
  row: ScriptRow,
  storyboard: string | undefined,
): Promise<RunOutcome> {
  try {
    const result = await context.models.runVideo({
      route: context.route,
      profileKey: task.profileKey,
      idempotencyKey: idempotencyKey(context, task),
      row,
      settings: context.version.snapshot.settings,
      storyboard,
    })
    return { ok: true, result, invocationId: result.invocationId }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof ModelTaskError
          ? error
          : new ModelTaskError('SCRIPT_VIDEO_TASK_FAILED', '视频生成失败'),
    }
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

function failurePatch(outcome: Extract<RunOutcome, { ok: false }>): TaskPatch {
  return {
    status: 'failed',
    result: {},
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
  const outcome = await runStoryboardCall(context, task, row)
  return context.store.updateTask(
    ownerOf(context),
    task.id,
    outcome.ok ? successPatch(outcome) : failurePatch(outcome),
    task,
  )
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
  const outcome = await runVideoCall(context, task, row, storyboard)
  return context.store.updateTask(
    ownerOf(context),
    task.id,
    outcome.ok ? successPatch(outcome) : failurePatch(outcome),
    task,
  )
}

async function executeTask(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
): Promise<ScriptVideoTaskRecord | null> {
  if (task.kind === 'storyboard') return executeStoryboard(context, task)
  return executeVideo(context, task)
}

async function runExisting(context: TaskContext, tasks: readonly ScriptVideoTaskRecord[]): Promise<void> {
  for (const task of tasks) {
    if (task.status !== 'pending') continue
    await executeTask(context, task)
  }
}

async function prepareRetryTask(
  context: TaskContext,
  task: ScriptVideoTaskRecord,
  profileKey: string,
): Promise<ScriptVideoTaskRecord | null> {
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
      result: {},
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

async function retryStoryboards(context: TaskContext, tasks: ScriptVideoTaskRecord[]): Promise<Set<string>> {
  const succeeded = new Set<string>()
  for (const task of tasks) {
    if (task.kind !== 'storyboard') continue
    const completed = await executeStoryboard(context, task)
    if (completed?.status === 'succeeded') succeeded.add(task.itemKey)
  }
  return succeeded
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

@Injectable()
export class ScriptVideoTasksService {
  constructor(@Inject(ScriptVideoModelService) private readonly models: ScriptVideoModelService) {}

  async runInitial(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    store: ScriptVideoStore,
    version: ScriptVideoVersionRecord,
  ): Promise<void> {
    const settings = version.snapshot.settings
    const context: TaskContext = { route, scope, store, version, models: this.models }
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

  async retryFailed(
    route: ScriptVideoRoute,
    scope: ScriptVideoHttpScope,
    store: ScriptVideoStore,
    version: ScriptVideoVersionRecord,
    input: RetryTasksInput,
  ): Promise<void> {
    const context: TaskContext = { route, scope, store, version, models: this.models }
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
    const succeeded = await retryStoryboards(context, prepared)
    if (input.kind === 'storyboard') {
      prepared.push(...(await claimDependentVideos(context, all, succeeded)))
    }
    for (const task of prepared) {
      if (task.kind === 'video') await executeVideo(context, task)
    }
  }
}
