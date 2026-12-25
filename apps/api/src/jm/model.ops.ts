import type { BudgetAccountRecord } from '../budget-records.js'
import type { ModelCapabilityView, ModelParameterFieldView } from '../mp-005-views.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './types.js'
import { JM_MODEL_PURPOSE, type JmJsonObject } from './types.js'
import { loadBudgetDetail } from './budget-ops-helpers.js'
import type { JmPauseReason } from './budget-estimate.js'
import { JmError } from './errors.js'
import { normalizeModelParameters } from './model-params.js'
import { callerOf, type JmOperationDeps, type JmProjectContext, type JmScopeContext } from './ops-shared.js'
import { evaluateAuthorization } from './policy.js'

export type JmModelView = {
  profileKey: string
  purpose: string
  displayName: string
  provider: string
  modelId: string
  capabilities: string[]
  configVersion: number
  parameters: Record<string, ModelParameterFieldView>
  rateLimit: { maxRequests: number; windowMs: number } | null
  available: boolean
  unavailableReason: ModelCapabilityView['unavailableReason']
  authorization: ModelCapabilityView['authorization']
}

type JmBudgetAccountView = {
  model: string
  unit: string
  limitAmount: number
  reservedAmount: number
  settledAmount: number
  reversedAmount: number
  availableAmount: number
  version: number
  updatedAt: string
}

export type JmBudgetView = {
  totals: {
    limitAmount: number
    reservedAmount: number
    settledAmount: number
    reversedAmount: number
    availableAmount: number
  }
  accounts: JmBudgetAccountView[]
}

function parameterFieldView(field: ModelParameterFieldView): ModelParameterFieldView {
  return {
    type: field.type,
    required: field.required,
    ...(Object.hasOwn(field, 'default') ? { default: field.default } : {}),
    ...(field.min === undefined ? {} : { min: field.min }),
    ...(field.max === undefined ? {} : { max: field.max }),
    ...(field.minLength === undefined ? {} : { minLength: field.minLength }),
    ...(field.maxLength === undefined ? {} : { maxLength: field.maxLength }),
    ...(field.enum === undefined ? {} : { enum: [...field.enum] }),
  }
}

function safeModelView(profile: ModelCapabilityView): JmModelView {
  const parameters: Record<string, ModelParameterFieldView> = {}
  for (const [name, field] of Object.entries(profile.parameters)) {
    parameters[name] = parameterFieldView(field)
  }
  return {
    profileKey: profile.profileKey,
    purpose: profile.purpose,
    displayName: profile.displayName,
    provider: profile.provider,
    modelId: profile.modelId,
    capabilities: [...profile.capabilities],
    configVersion: profile.configVersion,
    parameters,
    rateLimit:
      profile.rateLimit === null
        ? null
        : { maxRequests: profile.rateLimit.maxRequests, windowMs: profile.rateLimit.windowMs },
    available: profile.available,
    unavailableReason: profile.unavailableReason,
    authorization: {
      state: profile.authorization.state,
      authorized: profile.authorization.authorized,
      expiresAt: profile.authorization.expiresAt,
    },
  }
}

function budgetAccountView(account: BudgetAccountRecord): JmBudgetAccountView {
  return {
    model: account.model,
    unit: account.unit,
    limitAmount: account.limitAmount,
    reservedAmount: account.reservedAmount,
    settledAmount: account.settledAmount,
    reversedAmount: account.reversedAmount,
    availableAmount:
      account.limitAmount - account.reservedAmount - account.settledAmount + account.reversedAmount,
    version: account.version,
    updatedAt: account.updatedAt.toISOString(),
  }
}

function budgetView(accounts: readonly BudgetAccountRecord[]): JmBudgetView {
  const views = accounts.map(budgetAccountView)
  const totals = {
    limitAmount: 0,
    reservedAmount: 0,
    settledAmount: 0,
    reversedAmount: 0,
    availableAmount: 0,
  }
  for (const account of views) {
    totals.limitAmount += account.limitAmount
    totals.reservedAmount += account.reservedAmount
    totals.settledAmount += account.settledAmount
    totals.reversedAmount += account.reversedAmount
    totals.availableAmount += account.availableAmount
  }
  return { totals, accounts: views }
}

export async function listJmModels(
  deps: JmOperationDeps,
  context: JmScopeContext,
): Promise<{ purpose: string; models: JmModelView[]; budget: JmBudgetView }> {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_MODEL_PURPOSE },
    deps.traceId,
  )
  const budgetStore = await deps.budget()
  const summary = await budgetStore.budgetSummary({
    workspaceId: context.scope.workspaceId,
    ownerNamespace: context.scope.ownerNamespace,
    workbench: context.scope.workbench,
    userId: context.userId,
  })
  return {
    purpose: JM_MODEL_PURPOSE,
    models: profiles.map(safeModelView),
    budget: budgetView(summary.accounts),
  }
}

export type TaskModelSelection = {
  modelProfileKey: string | null
  modelParameters: JmJsonObject
}

export type ResolvedTaskModel = {
  modelProfileKey: string | null
  modelConfigVersion: number | null
  modelParameters: JmJsonObject
}

function preservedSnapshot(
  existing: JmTaskRecord | undefined,
  modelProfileKey: string,
): ResolvedTaskModel | null {
  if (!existing || existing.modelProfileKey !== modelProfileKey || existing.modelConfigVersion === null) {
    return null
  }
  return {
    modelProfileKey,
    modelConfigVersion: existing.modelConfigVersion,
    modelParameters: { ...existing.modelParameters },
  }
}

export async function resolveTaskModel(
  deps: JmOperationDeps,
  context: JmScopeContext,
  selection: TaskModelSelection,
  existing?: JmTaskRecord,
): Promise<ResolvedTaskModel> {
  if (selection.modelProfileKey === null) {
    if (Object.keys(selection.modelParameters).length > 0) {
      throw new JmError('JM_MODEL_PARAMETERS_INVALID', '未选择模型时不能设置模型参数', 'invalid_jm_input')
    }
    return { modelProfileKey: null, modelConfigVersion: null, modelParameters: {} }
  }
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_MODEL_PURPOSE },
    deps.traceId,
  )
  const profile = profiles.find((entry) => entry.profileKey === selection.modelProfileKey)
  if (!profile) {
    const preserved = preservedSnapshot(existing, selection.modelProfileKey)
    if (preserved) return preserved
    throw new JmError('JM_MODEL_NOT_FOUND', '所选模型不存在或尚未发布')
  }
  const normalized = normalizeModelParameters(profile.parameters, selection.modelParameters)
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  return {
    modelProfileKey: profile.profileKey,
    modelConfigVersion: profile.configVersion,
    modelParameters: normalized.value,
  }
}

export function mediaReady(
  task: JmTaskRecord,
  media: readonly JmTaskMediaRecord[],
): { person: JmTaskMediaRecord; voice: JmTaskMediaRecord } {
  const person = media.find((entry) => entry.taskId === task.id && entry.role === 'person')
  const voice = media.find((entry) => entry.taskId === task.id && entry.role === 'voice')
  if (task.libraryId === null || task.materialRevision === null || !person || !voice) {
    throw new JmError('JM_MATERIAL_REQUIRED', '请先套用包含人物和音色的授权素材库')
  }
  if (person.sourceLibraryId !== task.libraryId || voice.sourceLibraryId !== task.libraryId) {
    throw new JmError('JM_MATERIAL_UNAVAILABLE', '任务素材来源与素材库不一致，请重新套用')
  }
  return { person, voice }
}

export async function requireAuthorizedLibrary(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<void> {
  const library = task.libraryId === null ? null : await deps.store.libraryById(task.libraryId, context.scope)
  if (!library || library.status !== 'active') {
    throw new JmError('JM_MATERIAL_UNAVAILABLE', '原授权素材库已不可用，请重新套用授权素材')
  }
  evaluateAuthorization(library, {
    kind: task.kind,
    projectId: context.scope.projectId,
    nowMs: deps.now().getTime(),
  })
}

export function availabilityError(profile: ModelCapabilityView): JmError | null {
  if (
    profile.authorization.state === 'revoked' ||
    profile.unavailableReason === 'MODEL_AUTHORIZATION_REVOKED'
  ) {
    return new JmError('JM_AUTHORIZATION_REVOKED', '模型授权已撤销')
  }
  if (!profile.authorization.authorized || profile.unavailableReason === 'MODEL_AUTHORIZATION_EXPIRED') {
    return new JmError('JM_AUTHORIZATION_EXPIRED', '模型授权已过期')
  }
  if (profile.unavailableReason === 'MODEL_PROFILE_DISABLED') {
    return new JmError('JM_MODEL_DISABLED', '模型已停用')
  }
  if (!profile.available) return new JmError('JM_MODEL_UNAVAILABLE', '模型当前不可用')
  return null
}

export async function requireLiveModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<ModelCapabilityView> {
  if (task.modelProfileKey === null || task.modelConfigVersion === null) {
    throw new JmError('JM_MODEL_REQUIRED', '请先选择模型并保存草稿')
  }
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_MODEL_PURPOSE },
    deps.traceId,
  )
  const profile = profiles.find((entry) => entry.profileKey === task.modelProfileKey)
  if (!profile) throw new JmError('JM_MODEL_UNAVAILABLE', '模型配置当前不可用，请刷新模型列表')
  if (profile.configVersion !== task.modelConfigVersion) {
    throw new JmError('JM_MODEL_CONFIG_CHANGED', '模型配置已更新，请重新保存草稿后再生成')
  }
  const unavailable = availabilityError(profile)
  if (unavailable) throw unavailable
  const normalized = normalizeModelParameters(profile.parameters, task.modelParameters)
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  return profile
}

export async function assertBudgetReadyForGeneration(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  modelId: string,
): Promise<void> {
  if (task.segments.length === 0) return
  const budget = await loadBudgetDetail(deps, context, task, modelId)
  const hasBudgetSetup =
    task.budgetRequests.length > 0 || budget.pricing_status !== 'unverified' || budget.account !== null
  if (!hasBudgetSetup || !budget.paused || !budget.pause_reason) return
  const mapping: Partial<Record<JmPauseReason, JmError['code']>> = {
    PRICING_RULE_MISSING: 'JM_PRICING_RULE_MISSING',
    BUDGET_ACCOUNT_MISSING: 'JM_BUDGET_ACCOUNT_MISSING',
    TASK_BUDGET_EXCEEDED: 'JM_TASK_BUDGET_EXCEEDED',
    ACCOUNT_BUDGET_EXCEEDED: 'JM_BUDGET_EXCEEDED',
  }
  const code = mapping[budget.pause_reason]
  if (code) throw new JmError(code, budget.pause_message ?? '预算不足，已暂停下一次付费提交')
}

export async function checkGenerationReady(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  media: readonly JmTaskMediaRecord[],
): Promise<{ model: JmModelView }> {
  if (task.script.trim().length === 0) {
    throw new JmError('JM_SCRIPT_REQUIRED', '请先填写口播文案')
  }
  mediaReady(task, media)
  await requireAuthorizedLibrary(deps, context, task)
  const profile = await requireLiveModel(deps, context, task)
  await assertBudgetReadyForGeneration(deps, context, task, profile.modelId)
  return { model: safeModelView(profile) }
}
