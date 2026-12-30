import { createHash } from 'node:crypto'
import { JmError, JmStoreConflictError } from './errors.js'
import type { JmCreatedTask } from '../jm-store-types.js'
import { resolveTaskModel } from './model.ops.js'
import { createTiming } from './narration-plan-fields.js'
import { activeLibrary, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import type { CreateTaskInput } from './task-policy.js'
import {
  applyDefaultLibrary,
  applyLibraryCore,
  createTaskRecord,
  type DefaultApplyOutcome,
} from './task.ops.js'
import { stableStringify } from './tour/json.js'

function creationId({ userId, scope }: JmProjectContext, key: string) {
  const { workspaceId, ownerNamespace, workbench, projectId } = scope
  const domain = ['jm.task.create.v1', userId, workspaceId, ownerNamespace, workbench, projectId, key]
  const bytes = createHash('sha256').update(JSON.stringify(domain)).digest()
  // UUIDv8 保持 jmt_ 前缀和既有任务编号长度，与无键 UUIDv4 分离。
  bytes[6] = (bytes[6]! & 15) | 128
  bytes[8] = (bytes[8]! & 63) | 128
  const hex = bytes.toString('hex', 0, 16)
  return (
    'jmt_' +
    [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
  )
}

function creationIntent(
  context: JmProjectContext,
  input: CreateTaskInput,
  idempotencyKey: string | undefined,
) {
  if (idempotencyKey === undefined) return
  // 只摘要已解析的业务输入。显式 auto 会触发分段，须与省略时长规划区分。
  const body = { creditBudget: 600, shootingMode: 'tripod', wardrobe: '', ...input }
  return {
    id: creationId(context, idempotencyKey),
    createRequestDigest: createHash('sha256').update(stableStringify(body)).digest('hex'),
  }
}

export async function createProjectTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  { idempotencyKey, ...input }: CreateTaskInput,
): Promise<DefaultApplyOutcome> {
  const intent = creationIntent(context, input, idempotencyKey)
  // 先读原任务，避免重放受模型目录变化影响。真正插入时在事务内再次裁决。
  const original =
    intent &&
    (await deps.store.taskById(intent.id, context.scope, {
      createdByUserId: context.userId,
      createRequestDigest: intent.createRequestDigest,
    }))
  const task: JmCreatedTask = original ?? (await createNewTask(deps, context, input, intent))
  if (intent) return applyCreationDefault(deps, context, task)
  return applyDefaultLibrary(deps, context, task)
}

async function createNewTask(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: CreateTaskInput,
  intent: ReturnType<typeof creationIntent>,
) {
  const selection = await resolveTaskModel(deps, context, input)
  return createTaskRecord(deps, context, { ...input, ...createTiming(input), ...selection }, intent)
}

function terminalDefaultConflict(error: JmStoreConflictError) {
  return ['library_not_found', 'library_deleted', 'library_not_active', 'library_restore_conflict'].includes(
    error.reason,
  )
}

async function settledDefault(deps: JmOperationDeps, context: JmProjectContext, task: JmCreatedTask) {
  const latest = await deps.store.taskById(task.id, context.scope)
  const media = await deps.store.taskMediaFor(task.id, context.scope)
  return { task: latest ?? task, media, applied: false }
}

async function settleCreationDefault(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmCreatedTask,
  libraryId: string,
) {
  await deps.store.clearCreateDefault(task.id, context.scope, libraryId)
  return settledDefault(deps, context, task)
}

async function waitForCreationDefault(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmCreatedTask,
  libraryId: string,
) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50))
    const latest = await deps.store.taskById(task.id, context.scope)
    if (!latest) return settledDefault(deps, context, task)
    if (latest.libraryId === null && latest.createDefaultLibraryId === libraryId) continue
    const media = await deps.store.taskMediaFor(latest.id, context.scope)
    return { task: latest, media, applied: latest.libraryId === libraryId }
  }
  return null
}

// 创建事务已持久化默认库选择；重放只恢复原意图，不读取之后新设的默认库。
async function applyCreationDefault(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmCreatedTask,
): Promise<DefaultApplyOutcome> {
  const libraryId = task.libraryId === null ? (task.createDefaultLibraryId ?? null) : null
  if (libraryId === null) {
    const media = await deps.store.taskMediaFor(task.id, context.scope)
    return { task, media, applied: false }
  }
  try {
    const library = await activeLibrary(deps.store, libraryId, context.scope)
    return { ...(await applyLibraryCore(deps, context, task, library)), applied: true }
  } catch (error) {
    if (
      error instanceof JmError ||
      (error instanceof JmStoreConflictError && terminalDefaultConflict(error))
    ) {
      return settleCreationDefault(deps, context, task, libraryId)
    }
    if (error instanceof JmStoreConflictError) {
      const settled = await waitForCreationDefault(deps, context, task, libraryId)
      if (settled) return settled
    }
    throw error
  }
}
