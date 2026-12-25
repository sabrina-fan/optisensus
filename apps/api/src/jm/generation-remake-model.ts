import { selectedModelInfo } from './budget-ops-helpers.js'
import { pushBlocker, pushErrorBlocker } from './generation-remake-blockers.js'
import type { RemakeBlockerView, RemakeModelView } from './generation-remake-types.js'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.js'
import type { JmTaskRecord } from './types.js'

type SelectedModel = Awaited<ReturnType<typeof selectedModelInfo>>

export type RemakeModelResolution = {
  model: RemakeModelView | null
  budgetModelId: string | null
}

async function selectedFor(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  blockers: RemakeBlockerView[],
): Promise<SelectedModel | null> {
  try {
    return await selectedModelInfo(deps, context, task)
  } catch (error) {
    pushErrorBlocker(blockers, error)
    return null
  }
}

const REASON_BLOCKERS: Record<string, { code: string; message: string }> = {
  MODEL_AUTHORIZATION_REVOKED: { code: 'JM_AUTHORIZATION_REVOKED', message: '模型授权已撤销' },
  MODEL_AUTHORIZATION_EXPIRED: { code: 'JM_AUTHORIZATION_EXPIRED', message: '模型授权已过期' },
  MODEL_PROFILE_DISABLED: { code: 'JM_MODEL_DISABLED', message: '模型已停用' },
}

function pushAvailabilityBlocker(
  blockers: RemakeBlockerView[],
  task: JmTaskRecord,
  selected: SelectedModel | null,
): void {
  if (task.modelProfileKey === null || selected === null || selected.modelId === null) {
    pushBlocker(blockers, 'JM_MODEL_REQUIRED', '请先选择可用视频生成模型')
    return
  }
  const mapped = REASON_BLOCKERS[selected.unavailableReason ?? '']
  if (mapped) {
    pushBlocker(blockers, mapped.code, mapped.message)
    return
  }
  if (!selected.available) {
    pushBlocker(blockers, 'JM_MODEL_UNAVAILABLE', '模型当前不可用')
    return
  }
  const configChanged =
    task.modelConfigVersion !== null &&
    selected.configVersion !== null &&
    task.modelConfigVersion !== selected.configVersion
  if (configChanged) {
    pushBlocker(blockers, 'JM_MODEL_CONFIG_CHANGED', '模型配置已更新，请重新保存草稿后再生成')
  }
}

function modelViewOf(task: JmTaskRecord, selected: SelectedModel | null): RemakeModelView | null {
  if (task.modelProfileKey === null || selected === null || selected.modelId === null) return null
  const fallback = task.modelConfigVersion === null ? 1 : task.modelConfigVersion
  return {
    profileKey: task.modelProfileKey,
    configVersion: selected.configVersion === null ? fallback : selected.configVersion,
    modelId: selected.modelId,
  }
}

export async function resolveRemakeModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  blockers: RemakeBlockerView[],
): Promise<RemakeModelResolution> {
  const selected = await selectedFor(deps, context, task, blockers)
  pushAvailabilityBlocker(blockers, task, selected)
  return {
    model: modelViewOf(task, selected),
    budgetModelId: selected === null ? null : selected.modelId,
  }
}
