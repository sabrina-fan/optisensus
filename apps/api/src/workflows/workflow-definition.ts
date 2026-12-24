import { isIdentifier } from '../access-policy.ts'
import type { WorkflowAdapter } from './adapters/contract.ts'
import {
  WorkflowError,
  isRecord,
  type MediaSource,
  type WorkflowDefinition,
  type WorkflowInputSpec,
  type WorkflowRunInputs,
  type WorkflowStepDefinition,
} from './types.ts'

const ID_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/u
const SHA256 = /^[0-9a-f]{64}$/u
const INPUT_TYPES = ['media-source', 'text'] as const
const SOURCE_KEYS = ['versionId', 'sha256', 'byteSize', 'objectVersion', 'authorizationExpiresAt']
const SOURCE_OPTIONAL = ['assetId', 'width', 'height']
const MAX_INPUTS = 8
const MAX_STEPS = 32
const MAX_TEXT_LENGTH = 4096

function invalid(message: string): never {
  throw new WorkflowError('WORKFLOW_INVALID_DEFINITION', message)
}

function exactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = [...required, ...optional]
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    required.every((key) => Object.hasOwn(value, key))
  )
}

function nonEmptyString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function parseInputSpec(raw: unknown): WorkflowInputSpec {
  if (!isRecord(raw) || !exactKeys(raw, ['name', 'type'])) invalid('输入声明结构不合法')
  if (typeof raw.name !== 'string' || !ID_PATTERN.test(raw.name)) invalid('输入名称不合法')
  if (!INPUT_TYPES.includes(raw.type as (typeof INPUT_TYPES)[number])) invalid('输入类型不合法')
  return { name: raw.name, type: raw.type as WorkflowInputSpec['type'] }
}

function parseInputs(raw: unknown): WorkflowInputSpec[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_INPUTS) invalid('工作流必须声明 1-8 个输入')
  const inputs = raw.map(parseInputSpec)
  if (new Set(inputs.map((input) => input.name)).size !== inputs.length) invalid('输入名称不能重复')
  return inputs
}

function parseStringList(raw: unknown, label: string): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_STEPS) invalid(`${label} 必须是字符串数组`)
  const values = raw.map((item) => {
    if (typeof item !== 'string' || item.length === 0) invalid(`${label} 包含非法项`)
    return item
  })
  if (new Set(values).size !== values.length) invalid(`${label} 不能包含重复项`)
  return values
}

function parseStep(raw: unknown): WorkflowStepDefinition {
  if (!isRecord(raw) || !exactKeys(raw, ['id', 'title', 'type', 'action'], ['dependsOn', 'requires'])) {
    invalid('步骤结构不合法')
  }
  if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) invalid('步骤 ID 不合法')
  if (!nonEmptyString(raw.title, 80)) invalid('步骤标题不合法')
  if (raw.type !== 'execute' && raw.type !== 'confirm') invalid('步骤类型不合法')
  if (typeof raw.action !== 'string' || !ID_PATTERN.test(raw.action)) invalid('步骤动作不合法')
  return {
    id: raw.id,
    title: raw.title.trim(),
    type: raw.type,
    action: raw.action,
    dependsOn: parseStringList(raw.dependsOn, '依赖列表'),
    requires: parseStringList(raw.requires, '输入需求'),
  }
}

function validateStepRequires(step: WorkflowStepDefinition, inputNames: ReadonlySet<string>): void {
  if (step.requires.some((name) => !inputNames.has(name))) invalid(`步骤 ${step.id} 引用未声明输入`)
}

function validateExecuteStep(step: WorkflowStepDefinition, adapter: WorkflowAdapter): void {
  if (!Object.hasOwn(adapter.executeActions, step.action)) {
    invalid(`步骤 ${step.id} 的动作 ${step.action} 不属于当前工作台编排`)
  }
  if (!step.requires.includes('source')) invalid(`执行步骤 ${step.id} 必须声明 source 输入`)
}

function validateStepAction(step: WorkflowStepDefinition, adapter: WorkflowAdapter): void {
  if (step.type === 'execute') validateExecuteStep(step, adapter)
  else if (!adapter.confirmActions.includes(step.action)) {
    invalid(`确认步骤 ${step.id} 的动作 ${step.action} 不属于当前工作台编排`)
  }
}

function validateSemantics(definition: Omit<WorkflowDefinition, 'kind'>, adapter: WorkflowAdapter): void {
  const inputNames = new Set(definition.inputs.map((input) => input.name))
  const stepIds = new Set(definition.steps.map((step) => step.id))
  if (stepIds.size !== definition.steps.length) invalid('步骤 ID 不能重复')
  if (!definition.steps.some((step) => step.type === 'execute')) invalid('至少需要一个执行步骤')
  const source = definition.inputs.find((input) => input.name === 'source')
  if (source?.type !== 'media-source') invalid('必须声明 media-source 输入 source')
  for (const step of definition.steps) {
    if (step.dependsOn.some((dep) => !stepIds.has(dep))) invalid(`步骤 ${step.id} 依赖未知步骤`)
    validateStepRequires(step, inputNames)
    validateStepAction(step, adapter)
  }
}

export function parseWorkflowDefinition(raw: unknown, adapter: WorkflowAdapter): WorkflowDefinition {
  if (!isRecord(raw) || !exactKeys(raw, ['kind', 'inputs', 'steps'])) invalid('工作流定义结构不合法')
  if (typeof raw.kind !== 'string') invalid('工作流类型不合法')
  if (raw.kind !== adapter.kind) {
    throw new WorkflowError('WORKFLOW_KIND_MISMATCH', `工作流类型 ${raw.kind} 与 ${adapter.label} 不匹配`)
  }
  if (!Array.isArray(raw.steps) || raw.steps.length === 0 || raw.steps.length > MAX_STEPS) {
    invalid('工作流必须包含 1-32 个步骤')
  }
  const parsed = { inputs: parseInputs(raw.inputs), steps: raw.steps.map(parseStep) }
  validateSemantics(parsed, adapter)
  return { kind: adapter.kind, ...parsed }
}

export function parseWorkflowName(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 120) {
    throw new WorkflowError('INVALID_INPUT', '工作流名称不合法')
  }
  return value.trim()
}

function validOptionalSource(value: Record<string, unknown>): boolean {
  if (value.assetId !== undefined && (!isIdentifier(value.assetId) || value.assetId.length === 0)) {
    return false
  }
  for (const field of ['width', 'height'] as const) {
    const item = value[field]
    if (
      item !== undefined &&
      (typeof item !== 'number' || !Number.isSafeInteger(item) || item < 1 || item > 8192)
    ) {
      return false
    }
  }
  return true
}

function validRequiredSource(value: Record<string, unknown>): boolean {
  if (typeof value.versionId !== 'string' || !isIdentifier(value.versionId)) return false
  if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) return false
  if (typeof value.byteSize !== 'number' || !Number.isSafeInteger(value.byteSize) || value.byteSize < 1) {
    return false
  }
  if (!nonEmptyString(value.objectVersion, 512)) return false
  if (typeof value.authorizationExpiresAt !== 'string') return false
  return !Number.isNaN(Date.parse(value.authorizationExpiresAt))
}

export function parseMediaSource(value: unknown): MediaSource | undefined {
  if (!isRecord(value) || !exactKeys(value, SOURCE_KEYS, SOURCE_OPTIONAL)) return undefined
  if (!validRequiredSource(value) || !validOptionalSource(value)) return undefined
  const source: MediaSource = {
    ...(value.assetId === undefined ? {} : { assetId: value.assetId as string }),
    versionId: value.versionId as string,
    sha256: value.sha256 as string,
    byteSize: value.byteSize as number,
    objectVersion: value.objectVersion as string,
    authorizationExpiresAt: new Date(value.authorizationExpiresAt as string).toISOString(),
    ...(value.width === undefined ? {} : { width: value.width as number }),
    ...(value.height === undefined ? {} : { height: value.height as number }),
  }
  return source
}

function parseInputValue(spec: WorkflowInputSpec, value: unknown): unknown {
  if (spec.type === 'media-source') {
    const source = parseMediaSource(value)
    if (source === undefined)
      throw new WorkflowError('INVALID_INPUT', `输入 ${spec.name} 不是有效的媒体版本引用`)
    return source
  }
  if (!nonEmptyString(value, MAX_TEXT_LENGTH))
    throw new WorkflowError('INVALID_INPUT', `输入 ${spec.name} 不合法`)
  return value.trim()
}

export function parseRunInputs(definition: WorkflowDefinition, raw: unknown): WorkflowRunInputs {
  if (!isRecord(raw)) throw new WorkflowError('INVALID_INPUT', '运行输入必须为对象')
  const declared = new Set(definition.inputs.map((input) => input.name))
  const missing = definition.inputs
    .filter(
      (input) => !Object.hasOwn(raw, input.name) || raw[input.name] === undefined || raw[input.name] === null,
    )
    .map((input) => input.name)
  if (missing.length > 0) {
    throw new WorkflowError('WORKFLOW_INPUT_MISSING', `缺少必需输入：${missing.join('、')}`)
  }
  const unknown = Object.keys(raw).filter((name) => !declared.has(name))
  if (unknown.length > 0) throw new WorkflowError('INVALID_INPUT', `包含未声明输入：${unknown.join('、')}`)
  const inputs: Record<string, unknown> = {}
  for (const spec of definition.inputs) inputs[spec.name] = parseInputValue(spec, raw[spec.name])
  return inputs
}

export function mediaSourceOf(inputs: unknown): MediaSource {
  const source = isRecord(inputs) ? parseMediaSource(inputs.source) : undefined
  if (source === undefined) throw new WorkflowError('INVALID_INPUT', '运行输入缺少有效的媒体源')
  return source
}
