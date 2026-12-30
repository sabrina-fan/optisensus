import type { ModelCapabilityView } from '../mp-005-views.js'
import { parseGenerationBody, type ModelGenerationWorkflowInput } from '../mp-005-contract.js'
import { preflightGeneration } from '../mp-005-generation-preflight.js'
import { ScriptVideoError } from './errors.ts'
import type { ScriptRow, ScriptSettings } from './types.ts'

export function authorized(profile: ModelCapabilityView) {
  const { authorization } = profile
  return (
    profile.available &&
    profile.unavailableReason === null &&
    authorization.authorized &&
    authorization.state === 'active' &&
    (authorization.expiresAt === null || Date.parse(authorization.expiresAt) > Date.now())
  )
}

export function workflowOnly(profile: ModelCapabilityView | undefined) {
  return profile?.generation?.kinds.includes('workflow') && !profile.generation.kinds.includes('video')
}

export function workflowOptions(profile: ModelCapabilityView): ModelGenerationWorkflowInput[] {
  const { generation, capabilities } = profile
  if (
    profile.purpose !== 'media.generate' ||
    !authorized(profile) ||
    !generation?.kinds.includes('workflow') ||
    !capabilities.includes('generation.workflow') ||
    profile.parameters.prompt?.type !== 'string'
  )
    return []
  const prefix = 'generation.workflow.'
  const named = capabilities.filter((token) => token.startsWith(prefix) && token.length > prefix.length)
  return generation.workflows.flatMap(({ key, versions }) =>
    versions
      .filter((version) => !named.length || named.includes(prefix + key + '.' + version))
      .map((version) => ({ key, version })),
  )
}

export function unresolved(): never {
  throw new ScriptVideoError('SCRIPT_VIDEO_WORKFLOW_UNRESOLVED', '无法确认视频工作流版本')
}

function boundWorkflow(profile: ModelCapabilityView, settings: ScriptSettings) {
  const ref = settings.videoWorkflowRef
  if (!ref || typeof ref === 'string' || profile.profileKey !== settings.videoProfileKey) unresolved()
  const workflow = workflowOptions(profile).find(
    (item) => item.key === ref.key && item.version === ref.version,
  )
  if (!workflow) unresolved()
  return workflow
}

function generationFor(profile: ModelCapabilityView, settings: ScriptSettings, row: ScriptRow) {
  const workflow = boundWorkflow(profile, settings)
  const config = profile.generation
  if (!config?.aspectRatios.includes(row.ratio)) unresolved()
  const resolution = settings.videoQuality
  if (config.resolutions.length && !config.resolutions.includes(resolution)) unresolved()
  return {
    kind: 'workflow',
    workflow,
    references: [],
    count: 1,
    aspectRatio: row.ratio,
    ...(config.resolutions.length ? { resolution } : {}),
  }
}

export function workflowOrder(
  profile: ModelCapabilityView,
  settings: ScriptSettings,
  row: ScriptRow,
  parameters: Record<string, unknown>,
  idempotencyKey: string,
) {
  const generation = generationFor(profile, settings, row)
  const order = { purpose: profile.purpose, profileKey: profile.profileKey, idempotencyKey, parameters }
  const parsed = parseGenerationBody({ ...order, ...generation })
  if (!parsed) unresolved()
  // 发布档案的画幅已核对。仅当参数表另列画幅枚举时才检查该枚举。
  const { aspectRatio: _aspectRatio, ...rest } = parsed
  if (!preflightGeneration(profile, profile.parameters.aspectRatio ? parsed : rest, []).ok) unresolved()
  return {
    ...order,
    expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
    input: { generation },
  }
}
