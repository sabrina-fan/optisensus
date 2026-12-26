import { parseGenerationConfigInput, type ModelGenerationConfigInput } from './mp-005-admin-generation.ts'
import { hasExactKeys, isRecord } from './mp-005-contract-base.ts'

export type ModelGenerationConfigView = ModelGenerationConfigInput

const generationKeys = [
  'kinds',
  'aspectRatios',
  'resolutions',
  'maxCount',
  'referenceRoles',
  'maxReferences',
  'workflows',
] as const

// 已发布的响应必须完整，不允许用创建配置时的默认值补齐缺失字段。
export function parseGenerationConfigView(value: unknown): ModelGenerationConfigView | undefined {
  if (!isRecord(value) || !hasExactKeys(value, generationKeys)) return undefined
  if (generationKeys.some((key) => value[key] === undefined)) return undefined
  return parseGenerationConfigInput(value)
}
