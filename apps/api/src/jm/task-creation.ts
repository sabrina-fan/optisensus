import { createHash } from 'node:crypto'
import type { JmCreatedTask } from '../jm-store-types.js'
import { resolveTaskModel } from './model.ops.js'
import { createTiming } from './narration-plan-fields.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import type { CreateTaskInput } from './task-policy.js'
import { applyDefaultLibrary, createTaskRecord, type DefaultApplyOutcome } from './task.ops.js'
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
  if (original || task.replayed)
    return { task, media: await deps.store.taskMediaFor(task.id, context.scope), applied: false }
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
