import { asRecord } from '../../identity-client.ts'
import { activeImageProfile } from '../../image-creation-capabilities.ts'
import {
  buildMemberParameters,
  initialMemberValues,
  parseCapabilitiesEnvelope,
  type ModelCapability,
} from '../../model-settings-model.ts'
import type { CanvasNode, CanvasDocument } from '../../canvas-archive-types.ts'
import { validateOptions } from './canvas-node-request.ts'
import { field, nodeInputs } from './canvas-node-plan.ts'

type Binding = {
  profileKey: string
  modelId: string
  configVersion: number
  key: string
  version: string
}
export type WorkflowChoice = {
  binding: Binding
  label: string
  profile: ModelCapability
  roles: string[]
  limit: number
}

function enabled(profile: ModelCapability) {
  return (
    activeImageProfile(profile) &&
    !profile.unavailableReason &&
    profile.purpose === 'media.generate' &&
    profile.capabilities.includes('generation.workflow')
  )
}

function choices(profile: ModelCapability, raw: unknown): WorkflowChoice[] {
  const spec = asRecord(asRecord(raw)?.generation)
  if (
    !enabled(profile) ||
    !Array.isArray(spec?.kinds) ||
    !spec.kinds.includes('workflow') ||
    !Array.isArray(spec.workflows)
  )
    return []
  const { profileKey, modelId, configVersion } = profile
  const allowed = profile.capabilities.filter((c) => c.startsWith('generation.workflow.'))
  const roles = Array.isArray(spec.referenceRoles)
    ? spec.referenceRoles.filter((r): r is string => typeof r === 'string')
    : []
  const limit = typeof spec.maxReferences === 'number' ? spec.maxReferences : 0
  return spec.workflows.flatMap((rawEntry: unknown) => {
    const entry = asRecord(rawEntry)
    const key = field(entry?.key)
    if (!key || !Array.isArray(entry?.versions)) return []
    return entry.versions.flatMap((version: unknown) => {
      if (
        typeof version !== 'string' ||
        !version ||
        (allowed.length && !allowed.includes('generation.workflow.' + key + '.' + version))
      )
        return []
      return [
        {
          binding: { profileKey, modelId, configVersion, key, version },
          label: profile.displayName + ' · ' + key + ' ' + version,
          profile,
          roles,
          limit,
        },
      ]
    })
  })
}

export function workflowCatalog(payload: Record<string, unknown>) {
  const profiles = parseCapabilitiesEnvelope(payload)
  const raw = payload.profiles
  if (!profiles || !Array.isArray(raw)) throw new Error('工作流目录响应无效')
  return profiles.flatMap((profile, i) =>
    profiles.filter((p) => p.profileKey === profile.profileKey).length === 1 ? choices(profile, raw[i]) : [],
  )
}

export function workflowChoice(options: WorkflowChoice[], value: unknown) {
  const data = asRecord(value)
  return options.find(({ binding }) => Object.entries(binding).every(([key, v]) => data?.[key] === v))
}

export function workflowInput(
  canvas: { document: Pick<CanvasDocument, 'nodes' | 'edges'> },
  node: CanvasNode,
  choice: WorkflowChoice,
  draft?: string,
) {
  validateOptions({ ...node.metadata, workflowRef: undefined })
  const { binding, profile, roles, limit } = choice
  const { prompt, references, kind } = nodeInputs(canvas.document, node.id, draft)
  if (!['image', 'video', 'audio'].includes(kind)) throw new Error('文本节点不支持工作流')
  checkPrompt(profile, prompt, references.length)
  if (references.length > limit || references.some((ref) => !roles.includes(ref.role)))
    throw new Error('连线素材类型或数量与工作流不匹配')
  const values = buildMemberParameters(profile.parameters, {
    ...initialMemberValues(profile.parameters),
    prompt,
  })
  if (!values.ok) throw new Error(values.message)
  const { profileKey, modelId, configVersion, key, version } = binding
  return {
    purpose: profile.purpose,
    profileKey,
    expectedModel: { modelId, configVersion },
    kind: 'workflow',
    workflow: { key, version },
    count: 1,
    parameters: values.value,
    references,
  }
}

function checkPrompt(profile: ModelCapability, prompt: string, count: number) {
  if (!prompt && profile.parameters.prompt?.required) throw new Error('请填写提示词或连接文本')
  if (!prompt && !count) throw new Error('请连接工作流所需素材或填写提示词')
  if (prompt && profile.parameters.prompt?.type !== 'string') throw new Error('工作流未声明文本提示词输入')
}
