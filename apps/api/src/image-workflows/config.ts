import { exactRecord, fail, isRecord, validText } from './shared.ts'
import type {
  ImageWorkflowConfig,
  ImageWorkflowGenerationKind,
  ImageWorkflowReference,
  ImageWorkflowWorkflowRef,
} from './domain.ts'

const IDENTIFIER = /^[A-Za-z0-9._:-]{1,128}$/u
const ASPECT_RATIO = /^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$/u
const WORKFLOW_PART = /^[A-Za-z0-9._-]{1,64}$/u
const ROLES = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
  'mask',
] as const

function parseReference(value: unknown): ImageWorkflowReference {
  const record = exactRecord(
    value,
    ['role', 'assetId', 'versionId'],
    [],
    'IMAGE_WORKFLOW_CONFIG_INVALID',
    '图片工作流配置节点引用不合法',
  )
  if (!(ROLES as readonly unknown[]).includes(record.role)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点引用角色不合法')
  }
  if (!validText(record.assetId, 1, 128) || !IDENTIFIER.test(record.assetId)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点引用素材不合法')
  }
  if (!validText(record.versionId, 1, 128) || !IDENTIFIER.test(record.versionId)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点引用版本不合法')
  }
  return {
    role: record.role as ImageWorkflowReference['role'],
    assetId: record.assetId,
    versionId: record.versionId,
  }
}

function parseWorkflowRef(value: unknown): ImageWorkflowWorkflowRef {
  const record = exactRecord(
    value,
    ['key', 'version'],
    [],
    'IMAGE_WORKFLOW_CONFIG_INVALID',
    '图片工作流配置节点工作流引用不合法',
  )
  if (!validText(record.key, 1, 64) || !WORKFLOW_PART.test(record.key)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点工作流键不合法')
  }
  if (!validText(record.version, 1, 64) || !WORKFLOW_PART.test(record.version)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点工作流版本不合法')
  }
  return { key: record.key, version: record.version }
}

function isJsonPrimitive(value: unknown): value is string | boolean | null {
  return value === null || typeof value === 'string' || typeof value === 'boolean'
}

function finiteJsonNumber(value: number): number {
  if (!Number.isFinite(value)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置参数必须是有限 JSON')
  }
  return value
}

function clonePlainObject(value: unknown, depth: number): Record<string, unknown> {
  if (!isRecord(value)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置参数必须是 JSON 对象')
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置参数必须是纯 JSON 对象')
  }
  const entries = Object.entries(value).map(([key, item]) => [key, cloneParameters(item, depth + 1)])
  return Object.fromEntries(entries) as Record<string, unknown>
}

function cloneParameters(value: unknown, depth: number): unknown {
  if (depth > 8) fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置参数嵌套过深')
  if (isJsonPrimitive(value)) return value
  if (typeof value === 'number') return finiteJsonNumber(value)
  if (Array.isArray(value)) return value.map((item) => cloneParameters(item, depth + 1))
  return clonePlainObject(value, depth)
}

function parseConfigParameters(value: unknown): Record<string, unknown> {
  if (value === undefined) return {}
  const cloned = cloneParameters(value, 0)
  if (!isRecord(cloned)) fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置参数必须是对象')
  return cloned
}

function parseConfigReferences(value: unknown): ImageWorkflowReference[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 8) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点引用列表不合法')
  }
  return value.map(parseReference)
}

function configProfileKeyOf(value: unknown): string {
  if (!validText(value, 1, 128) || !IDENTIFIER.test(value)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点模型配置键不合法')
  }
  return value
}

function configKindOf(value: unknown): ImageWorkflowGenerationKind {
  const kind = value === undefined ? 'image' : value
  if (kind !== 'image' && kind !== 'workflow') {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点生成类型不合法')
  }
  return kind
}

function validateKindWorkflow(kind: ImageWorkflowGenerationKind, workflow: unknown): void {
  if (kind === 'workflow' && workflow === undefined) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点缺少工作流版本')
  }
  if (kind === 'image' && workflow !== undefined) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片生成配置不能指定工作流版本')
  }
}

function configAspectRatioOf(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (!validText(value, 1, 32) || !ASPECT_RATIO.test(value)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点宽高比不合法')
  }
  return value
}

function validConfigCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 10
}

function configCountOf(value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (!validConfigCount(value)) {
    fail('IMAGE_WORKFLOW_CONFIG_INVALID', '图片工作流配置节点数量不合法')
  }
  return value
}

export function parseImageWorkflowConfig(value: unknown): ImageWorkflowConfig {
  const record = exactRecord(
    value,
    ['profileKey'],
    ['kind', 'parameters', 'aspectRatio', 'count', 'references', 'workflow'],
    'IMAGE_WORKFLOW_CONFIG_INVALID',
    '图片工作流配置节点配置不合法',
  )
  const profileKey = configProfileKeyOf(record.profileKey)
  const kind = configKindOf(record.kind)
  validateKindWorkflow(kind, record.workflow)
  const aspectRatio = configAspectRatioOf(record.aspectRatio)
  const count = configCountOf(record.count)
  return {
    profileKey,
    kind,
    parameters: parseConfigParameters(record.parameters),
    references: parseConfigReferences(record.references),
    ...(aspectRatio === undefined ? {} : { aspectRatio }),
    ...(count === undefined ? {} : { count }),
    ...(record.workflow === undefined ? {} : { workflow: parseWorkflowRef(record.workflow) }),
  }
}
