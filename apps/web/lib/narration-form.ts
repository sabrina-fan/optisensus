import { inputYuan, parseYuan, type BudgetInput } from './jm-cny.ts'
import {
  buildMemberParameters,
  initialMemberValues,
  type ModelCapability,
  type ModelParameterField,
} from './model-settings-model.ts'
import { fallbackTourSettings, type TourSettings } from './narration-tour-types.ts'
import type { JmDurationSource, JmTask, NarrationTaskCore, NarrationTimingFields } from './narration-types.ts'

export type NarrationForm = {
  kind: 'narration' | 'tour'
  tourSettings: TourSettings
  name: string
  script: string
  scene: string
  speed: string
  budget: string
  budgetCny?: string | undefined
  creditBudget: string | undefined
  durationSource: JmDurationSource
  expectedSeconds: string
  timingTouched: boolean
  libraryId: string
  modelProfileKey: string
  parameterValues: Record<string, string | boolean>
}

export type NarrationSnapshot = {
  modelProfileKey: string
  modelParameters: Record<string, unknown>
}

export type NarrationFormResult<T> = { ok: true; value: T } | { ok: false; message: string }

export function emptyNarrationForm(): NarrationForm {
  return {
    kind: 'narration',
    tourSettings: fallbackTourSettings(),
    name: '',
    script: '',
    scene: '',
    speed: '6.3',
    budget: '100',
    creditBudget: '600',
    durationSource: 'auto',
    expectedSeconds: '',
    timingTouched: false,
    libraryId: '',
    modelProfileKey: '',
    parameterValues: {},
  }
}

function valuesFromStored(
  fields: Record<string, ModelParameterField>,
  stored: Record<string, unknown>,
): Record<string, string | boolean> {
  const values = initialMemberValues(fields)
  for (const [name, field] of Object.entries(fields)) {
    if (!Object.hasOwn(stored, name)) continue
    const raw = stored[name]
    if (field.type === 'boolean' && typeof raw === 'boolean') values[name] = raw
    else if (typeof raw === 'string') values[name] = raw
    else if (typeof raw === 'number' && Number.isFinite(raw)) values[name] = String(raw)
  }
  return values
}

export function selectedModelOf(
  models: readonly ModelCapability[],
  profileKey: string,
): ModelCapability | undefined {
  return profileKey.length === 0 ? undefined : models.find((model) => model.profileKey === profileKey)
}

function expectedSecondsOf(task: JmTask): string {
  return task.expected_seconds === null ? '' : String(task.expected_seconds)
}

function timingTouchedOf(task: JmTask): boolean {
  return (
    task.timing !== null ||
    task.pace_profile !== null ||
    task.duration_source !== 'auto' ||
    task.expected_seconds !== null
  )
}

function optionalTextOf(value: string | null): string {
  return value ?? ''
}

function tourSettingsOf(task: JmTask): TourSettings {
  return task.tour_settings ?? fallbackTourSettings()
}

export function formFromTask(task: JmTask, models: readonly ModelCapability[]): NarrationForm {
  const profileKey = optionalTextOf(task.modelProfileKey)
  const model = selectedModelOf(models, profileKey)
  return {
    kind: task.kind === 'tour' ? 'tour' : 'narration',
    tourSettings: tourSettingsOf(task),
    name: task.name,
    script: task.script,
    scene: task.scene,
    speed: String(task.speed),
    ...budgetFields(task),
    durationSource: task.duration_source,
    expectedSeconds: expectedSecondsOf(task),
    timingTouched: timingTouchedOf(task),
    libraryId: optionalTextOf(task.libraryId),
    modelProfileKey: profileKey,
    parameterValues: model ? valuesFromStored(model.parameters, task.modelParameters) : {},
  }
}

export function selectModelInForm(
  form: NarrationForm,
  profileKey: string,
  models: readonly ModelCapability[],
): NarrationForm {
  const model = selectedModelOf(models, profileKey)
  return {
    ...form,
    modelProfileKey: profileKey,
    parameterValues: model ? initialMemberValues(model.parameters) : {},
  }
}

export function snapshotOfTask(task: JmTask | null): NarrationSnapshot | undefined {
  if (!task || task.modelProfileKey === null || task.modelConfigVersion === null) return undefined
  return { modelProfileKey: task.modelProfileKey, modelParameters: task.modelParameters }
}

type Basics = BudgetInput & {
  name: string
  script: string
  scene: string
  speed: number
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function parseTaskName(raw: string): NarrationFormResult<string> {
  const name = raw.trim()
  if (name.length === 0) return { ok: false, message: '请填写任务名称' }
  if (name.length > 80) return { ok: false, message: '任务名称不能超过 80 个字符' }
  if (hasControlCharacter(name)) return { ok: false, message: '任务名称不能包含控制字符' }
  return { ok: true, value: name }
}

export type BudgetFields = Pick<NarrationForm, 'budget' | 'creditBudget' | 'budgetCny'>

export function budgetFields(task: JmTask | null): BudgetFields {
  return {
    budget: String(task?.budget ?? ''),
    ...(task?.budget_cny !== undefined ? { budgetCny: inputYuan(task.budget_cny) } : {}),
    creditBudget: task?.credit_budget == null ? undefined : String(task.credit_budget),
  }
}

export function parseBudget(raw: string, unit: '微元' | '积分' = '微元'): NarrationFormResult<number> {
  const text = raw.trim()
  if (!text) return { ok: false, message: unit === '积分' ? '请填写积分上限' : '请填写预算' }
  const value = Number(text)
  // 转成 Number 后，小数尾数可能因精度限制消失。
  if (value < 1 || !/^\d+(?:\.0+)?$/u.test(text)) {
    return { ok: false, message: '请输入大于 0 的整数，单位为' + unit }
  }
  if (!Number.isSafeInteger(value)) {
    return { ok: false, message: `预算不能超过 ${Number.MAX_SAFE_INTEGER} ` + unit }
  }
  return { ok: true, value }
}

export function parseBudgetFields(
  fields: BudgetFields,
  existing?: number | null,
): NarrationFormResult<BudgetInput> {
  const fee = fields.budgetCny === undefined ? parseBudget(fields.budget) : parseYuan(fields.budgetCny)
  if (!fee.ok) return fee
  const amount = typeof fee.value === 'number' ? { budget: fee.value } : { budget_cny: fee.value }
  if (fields.creditBudget === undefined || (existing != null && fields.creditBudget === String(existing)))
    return { ok: true, value: amount }
  const points = parseBudget(fields.creditBudget, '积分')
  if (!points.ok) return points
  return { ok: true, value: { ...amount, credit_budget: points.value } }
}

function parseBasics(form: NarrationForm): NarrationFormResult<Basics> {
  const name = parseTaskName(form.name)
  if (!name.ok) return name
  if (form.script.length > 200_000) return { ok: false, message: '口播文案不能超过 200000 个字符' }
  if (form.scene.length > 20_000) return { ok: false, message: '场景描述不能超过 20000 个字符' }
  if (!form.speed.trim()) return { ok: false, message: '请填写语速' }
  const speed = Number(form.speed)
  if (!Number.isFinite(speed) || speed <= 0) return { ok: false, message: '语速必须为大于 0 的数字' }
  const budget = parseBudgetFields(form)
  if (!budget.ok) return budget
  return {
    ok: true,
    value: {
      name: name.value,
      script: form.script,
      scene: form.scene,
      speed,
      ...budget.value,
    },
  }
}

function parseSelection(
  form: NarrationForm,
  model: ModelCapability | undefined,
  snapshot: NarrationSnapshot | undefined,
): NarrationFormResult<Pick<NarrationTaskCore, 'modelProfileKey' | 'modelParameters'>> {
  if (form.modelProfileKey.length === 0) {
    return { ok: true, value: { modelProfileKey: null, modelParameters: {} } }
  }
  if (model) {
    const parameters = buildMemberParameters(model.parameters, form.parameterValues)
    if (!parameters.ok) return parameters
    return {
      ok: true,
      value: { modelProfileKey: model.profileKey, modelParameters: parameters.value },
    }
  }
  if (snapshot && snapshot.modelProfileKey === form.modelProfileKey) {
    return {
      ok: true,
      value: { modelProfileKey: snapshot.modelProfileKey, modelParameters: snapshot.modelParameters },
    }
  }
  return { ok: false, message: '所选模型已不在平台可用配置中，请重新选择' }
}

function parseTimingFields(form: NarrationForm): NarrationFormResult<NarrationTimingFields> {
  if (!form.timingTouched) return { ok: true, value: {} }
  if (!['auto', 'text', 'benchmark'].includes(form.durationSource)) {
    return { ok: false, message: '时长来源无效' }
  }
  const raw = form.expectedSeconds.trim()
  let expectedSeconds: number | null = null
  if (raw.length > 0) {
    const value = Number(raw)
    if (!Number.isFinite(value) || value <= 0 || value > 6000) {
      return { ok: false, message: '预计总时长须大于0且不超过6000秒' }
    }
    expectedSeconds = value
  }
  return {
    ok: true,
    value: { duration_source: form.durationSource, expected_seconds: expectedSeconds },
  }
}

export function buildNarrationPayload(
  form: NarrationForm,
  model: ModelCapability | undefined,
  snapshot?: NarrationSnapshot,
): NarrationFormResult<NarrationTaskCore & NarrationTimingFields> {
  const basics = parseBasics(form)
  if (!basics.ok) return basics
  const selection = parseSelection(form, model, snapshot)
  if (!selection.ok) return selection
  const timing = parseTimingFields(form)
  if (!timing.ok) return timing
  return { ok: true, value: { ...basics.value, ...selection.value, ...timing.value } }
}

export function samePaceForm(form: NarrationForm, saved: NarrationForm): boolean {
  const fields = [
    'script',
    'speed',
    'expectedSeconds',
    'durationSource',
    'name',
    'scene',
    'budget',
    'budgetCny',
    'creditBudget',
    'modelProfileKey',
  ] as const
  return (
    fields.every((key) => form[key] === saved[key]) &&
    JSON.stringify(form.parameterValues) === JSON.stringify(saved.parameterValues)
  )
}
