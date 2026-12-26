import { runAdapter } from '../adapter.mts'
import type { JmOperationDeps, JmProjectContext } from '../../../apps/api/src/jm/ops-shared.ts'
import type { JmCreateTaskStoreInput, JmUpdateTaskStoreInput } from '../../../apps/api/src/jm-store-types.ts'
import type { ModelCapabilityView } from '../../../apps/api/src/mp-005-views.ts'
import type { JmJsonObject, JmTaskRecord } from '../../../apps/api/src/jm/types.ts'
// 仅提供本场景的外部端口，调用未配置的方法会直接失败。
function fixture<T>(fields: Partial<T>): T {
  return fields as T
}

const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const context: JmProjectContext = {
  userId: 'author',
  scope: { workspaceId: 'space', ownerNamespace: 'team', workbench: 'jm', projectId: 'garden' },
}
const { parseCreateTaskBody, parseJm } = await import('../../../apps/api/src/jm/policy.ts')
const { resolveTaskModel } = await import('../../../apps/api/src/jm/model.ops.ts')
const { parseUpdateTaskBody } = await import('../../../apps/api/src/jm/task-policy.ts')
const { assertVersion, selectionForUpdate } =
  await import('../../../apps/api/src/jm/narration-plan-fields.ts')
const { updatedTaskInput } = await import('../../../apps/api/src/jm/narration-update-input.ts')
const { createTaskRecord, updateTaskRecord } = await import('../../../apps/api/src/jm/task.ops.ts')

const film = fixture<ModelCapabilityView>({
  profileKey: 'film',
  configVersion: 7,
  parameters: {
    duration: { type: 'integer', required: true, min: 5, max: 30 },
    muted: { type: 'boolean', required: false, default: false },
  },
})
function draftFields({
  name,
  script,
  scene,
  speed,
  budget,
  modelProfileKey,
  modelConfigVersion,
  modelParameters,
}: JmCreateTaskStoreInput | JmUpdateTaskStoreInput) {
  return { name, script, scene, speed, budget, modelProfileKey, modelConfigVersion, modelParameters }
}
await runAdapter(async (input: JmJsonObject) => {
  const writes: unknown[] = []
  const deps = fixture<JmOperationDeps>({
    now: () => new Date('2026-01-01T00:00:00Z'),
    models: fixture<JmOperationDeps['models']>({ listCapabilities: async () => [film] }),
    store: fixture<JmOperationDeps['store']>({
      createTask: async (request) => {
        writes.push({ ...draftFields(request), spent: request.spent })
        return fixture<JmTaskRecord>({ id: request.id })
      },
      updateTask: async (request) => {
        writes.push({ ...draftFields(request), expectedVersion: request.expectedVersion })
        return fixture<JmTaskRecord>({ id: request.taskId })
      },
      taskMediaFor: async () => [],
    }),
  })
  try {
    if (Object.hasOwn(input, 'edit')) {
      const task = fixture<JmTaskRecord>({
        id: 'task',
        kind: 'narration',
        version: 3,
        segments: [],
        script: '上午好。',
        scene: '公园',
        shootingMode: 'tripod',
        wardrobe: '',
        modelProfileKey: 'film',
        modelConfigVersion: 6,
        modelParameters: { duration: 8, muted: true },
      })
      const edit = parseJm(parseUpdateTaskBody(input.edit))
      assertVersion(task, edit.expectedVersion)
      const selection = await selectionForUpdate(deps, context, task, edit)
      const update = await updatedTaskInput(deps, context, task, edit, selection)
      await updateTaskRecord(deps, context, task, update)
      return { writes }
    }
    const draft = parseJm(parseCreateTaskBody(input))
    const model = await resolveTaskModel(deps, context, draft)
    await createTaskRecord(deps, context, { ...draft, ...model })
    return { writes }
  } catch (error) {
    if (
      error instanceof JmError &&
      ['JM_TASK_CONFLICT', 'INVALID_JM_INPUT', 'JM_MODEL_PARAMETERS_INVALID', 'JM_MODEL_NOT_FOUND'].includes(
        error.code,
      )
    )
      return { error: error.code, writes }
    throw error
  }
})
