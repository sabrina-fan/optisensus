import { VIDEO_PAUSE_CODES } from './video-preflight.ts'
import { meterVideo, chargeOnlyRow } from './video-meter.ts'
import { budgetTotals } from '../usage-totals.js'
import { assertJmVideo, assertVideoRows, supportsJmVideo } from './model-video.ts'
import { snakeMoney } from './money-views.js'
import type { BudgetAccountRecord } from '../budget-records.js'
import type { ModelCapabilityView, ModelParameterFieldView } from '../mp-005-views.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './types.js'
import { JM_MODEL_PURPOSE, type JmJsonObject } from './types.js'
import { accountSnapshotOf, loadBudgetDetail, requireLiveModel } from './budget-ops-helpers.js'
import { PAUSE_MESSAGES, type JmPauseReason } from './budget-estimate.js'
import { JmError } from './errors.js'
import { normalizeModelParameters } from './model-params.js'
import { callerOf, type JmOperationDeps, type JmProjectContext, type JmScopeContext } from './ops-shared.js'
import { evaluateAuthorization } from './policy.js'

export type JmModelView = Omit<ModelCapabilityView, 'unavailableReason'> & {
  unavailableReason: ModelCapabilityView['unavailableReason'] | 'MODEL_GENERATION_COMBINATION_UNSUPPORTED'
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

export type JmBudgetView = ReturnType<typeof budgetTotals> & {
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

function catalogModel(profile: ModelCapabilityView): JmModelView {
  const model = safeModelView(profile)
  if (!model.available || supportsJmVideo(model)) return model
  return { ...model, available: false, unavailableReason: 'MODEL_GENERATION_COMBINATION_UNSUPPORTED' }
}

function safeModelView(profile: ModelCapabilityView): ModelCapabilityView {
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
    ...(profile.generation ? { generation: profile.generation } : {}),
    available: profile.available,
    unavailableReason: profile.unavailableReason,
    authorization: {
      state: profile.authorization.state,
      authorized: profile.authorization.authorized,
      expiresAt: profile.authorization.expiresAt,
    },
  }
}

const accountFields = [
  'limitAmount',
  'reservedAmount',
  'settledAmount',
  'reversedAmount',
  'availableAmount',
] as const
function budgetAccountView(account: BudgetAccountRecord): JmBudgetAccountView {
  return {
    ...accountSnapshotOf(account),
    ...(account.feeCurrency === 'CNY' && snakeMoney(accountSnapshotOf(account), accountFields)),
    version: account.version,
    updatedAt: account.updatedAt.toISOString(),
  }
}

function budgetView(accounts: readonly BudgetAccountRecord[]): JmBudgetView {
  return { ...budgetTotals(accounts, true), accounts: accounts.map(budgetAccountView) }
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
    models: profiles.map(catalogModel),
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

async function requireValidModelParameters(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<ModelCapabilityView> {
  const profile = await requireLiveModel(deps, context, task)
  const normalized = normalizeModelParameters(profile.parameters, task.modelParameters)
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  return profile
}

function generationBudgetRow(budget: Awaited<ReturnType<typeof loadBudgetDetail>>, segmentIndex?: number) {
  const row = budget.rows.find((entry) => entry.index === segmentIndex)
  if (segmentIndex !== undefined && !row) throw new JmError('JM_SEGMENTS_INVALID', '分段不存在')
  return row
}

async function assertBudgetReadyForGeneration(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  profile: ModelCapabilityView,
  segmentIndex?: number,
): Promise<void> {
  if (task.segments.length === 0) return
  const budget = await loadBudgetDetail(deps, context, task, profile.modelId)
  assertVideoRows(profile, task, budget.rows, segmentIndex)
  if (segmentIndex === undefined && !hasSetup(task, budget)) return
  const row = generationBudgetRow(budget, segmentIndex)
  const reason = row ? row.pause_reason : budget.pause_reason
  if (!reason || canProceedWithoutBudget(task, reason, segmentIndex)) return
  if (row && reason === 'REVIEW_REQUIRED' && chargeOnlyRow(task, row)) return
  const mapping: Record<JmPauseReason, JmError['code']> = {
    ...VIDEO_PAUSE_CODES,
    SEGMENT_ACTIVE: 'JM_SEGMENT_BUDGET_ACTIVE',
    REVIEW_REQUIRED: 'JM_SEGMENT_BUDGET_ACTIVE',
    PRICING_RULE_MISSING: 'JM_PRICING_RULE_MISSING',
    BUDGET_ACCOUNT_MISSING: 'JM_BUDGET_ACCOUNT_MISSING',
    TASK_BUDGET_EXCEEDED: 'JM_TASK_BUDGET_EXCEEDED',
    ACCOUNT_BUDGET_EXCEEDED: 'JM_BUDGET_EXCEEDED',
  }
  throw new JmError(mapping[reason], PAUSE_MESSAGES[reason])
}

export async function checkGenerationReady(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  media: readonly JmTaskMediaRecord[],
  segmentIndex?: number,
): Promise<{ model: ModelCapabilityView }> {
  if (task.script.trim().length === 0) {
    throw new JmError('JM_SCRIPT_REQUIRED', '请先填写口播文案')
  }
  mediaReady(task, media)
  await requireAuthorizedLibrary(deps, context, task)
  const profile = await requireValidModelParameters(deps, context, task)
  assertJmVideo(profile)
  await assertBudgetReadyForGeneration(deps, context, task, profile, segmentIndex)
  return { model: safeModelView(profile) }
}

function canProceedWithoutBudget(task: JmTaskRecord, reason: JmPauseReason, segmentIndex?: number) {
  if (reason === 'BUDGET_ACCOUNT_MISSING') return meterVideo(task)
  return (
    (meterVideo(task) || (task.feeCurrency === 'CNY' && segmentIndex !== undefined)) &&
    ['PRICING_RULE_MISSING', 'TASK_BUDGET_EXCEEDED', 'ACCOUNT_BUDGET_EXCEEDED'].includes(reason)
  )
}

function hasSetup(task: JmTaskRecord, budget: Awaited<ReturnType<typeof loadBudgetDetail>>) {
  return task.budgetRequests.length > 0 || budget.pricing_status !== 'unverified' || budget.account !== null
}
