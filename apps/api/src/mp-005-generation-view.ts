import { parseGenerationConfigInput, type ModelGenerationConfigInput } from './mp-005-admin-generation.ts'
import { hasExactKeys, isRecord } from './mp-005-contract-base.ts'

export type ModelGenerationConfigView = ModelGenerationConfigInput & { modes?: string[] }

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
export function parseGenerationConfigView(
  value: unknown,
  provider: unknown,
): ModelGenerationConfigView | undefined {
  if (!isRecord(value)) return undefined
  const { modes, videoControls, ...base } = value
  if (!hasExactKeys(base, generationKeys) || generationKeys.some((key) => base[key] === undefined))
    return undefined
  const config = parseGenerationConfigInput({ ...base, videoControls }, provider)
  if (!config || modes === undefined) return config
  const supported = ['text2video', 'image2video', 'frames2video', 'multimodal2video']
  if (
    provider !== 'jimeng' ||
    !Array.isArray(modes) ||
    new Set(modes).size !== modes.length ||
    !modes.every((m: unknown): m is string => typeof m === 'string' && supported.includes(m))
  )
    return undefined
  return { ...config, modes }
}
