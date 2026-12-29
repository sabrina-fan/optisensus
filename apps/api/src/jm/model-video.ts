import { isVideoAdapter } from '../mp-005-video-preflight.ts'
import { preflightGeneration } from '../mp-005-generation-preflight.ts'
import type { ModelGenerationConfigView } from '../mp-005-generation-view.ts'
import type { ModelCapabilityView } from '../mp-005-views.ts'
import { segmentGenerationProfile, type JmResolution } from './budget-estimate.ts'
import type { JmBudgetRowView } from './budget-estimate-types.ts'
import { JmError } from './errors.ts'
import type { JmGenerationRecord } from './generation-types.ts'
import type { JmTaskRecord } from './types.ts'

const requiredRatio = segmentGenerationProfile('tour', 1, {}).aspectRatio

// 目录无任务上下文。两种任务都必须能同时携带人物与声音，档位按具体分段再核对。
export function supportsJmVideo({ generation, provider }: ModelCapabilityView): boolean {
  if (provider === 'jimeng' && !generation?.modes?.includes('multimodal2video')) return false
  if (!generation) return true
  return supportsReferences(generation)
}
function supportsReferences(generation: ModelGenerationConfigView) {
  return (
    generation.kinds.includes('video') &&
    generation.aspectRatios.includes(requiredRatio) &&
    generation.resolutions.some(
      (value) => segmentGenerationProfile('narration', 1, { resolution: value }).resolution === value,
    ) &&
    generation.referenceRoles.includes('reference') &&
    generation.referenceRoles.includes('audio_reference') &&
    generation.maxReferences >= 2
  )
}

function unsupported(message: string): never {
  throw new JmError('JM_MODEL_UNAVAILABLE', message)
}

export function assertJmVideo(model: ModelCapabilityView) {
  if (!supportsJmVideo(model)) unsupported('所选模型不支持即梦所需的竖屏视频档位或人物与音频参考组合')
}

function minimumReferences(task: JmTaskRecord, index: number) {
  // 口播后续段另需第一段尾帧。可选素材由生成计划按真实引用核对。
  return task.kind === 'narration' && index > 1 ? 3 : 2
}

export function assertVideoRows(
  model: ModelCapabilityView,
  task: JmTaskRecord,
  rows: JmBudgetRowView[],
  segmentIndex?: number,
) {
  if (!model.generation) return
  for (const row of rows) {
    const pending = ['draft', 'released', 'cancelled'].includes(row.state)
    if (segmentIndex === undefined ? pending : row.index === segmentIndex) {
      assertDuration(model, row)
      assertVideoSegment(
        model.generation,
        row.profile.resolution,
        minimumReferences(task, row.index),
        `${task.kind === 'tour' ? '带看' : '口播'}第 ${row.index} 段`,
      )
    }
  }
}

function assertVideoSegment(
  generation: ModelGenerationConfigView,
  resolution: JmResolution,
  minReferences: number,
  target = '本段',
) {
  if (!generation.resolutions.includes(resolution))
    unsupported(
      `${target}需要 ${resolution}，当前模型仅支持 ${generation.resolutions.join('、')}。请改选支持 ${resolution} 的模型并重新检查。`,
    )
  if (generation.maxReferences < minReferences)
    unsupported(`本段至少需要 ${minReferences} 个参考，超过模型上限`)
}

type Scene = Pick<JmGenerationRecord, 'resolution' | 'aspectRatio' | 'references' | 'parameters'>

export function assertVideoPlan(model: ModelCapabilityView, scene: Scene, key: string) {
  if (model.provider === 'jimeng') assertJmVideo(model)
  const { generation } = model
  if (!generation) return
  // 其他适配器在旧档案中使用 video.generate 能力，不要求通用网关的 generation.* 标签。
  if (!isVideoAdapter(model.provider)) {
    assertJmVideo(model)
    assertVideoSegment(generation, scene.resolution, scene.references.length)
    if (scene.references.some((ref) => !generation.referenceRoles.includes(ref.role)))
      unsupported('模型不支持本段所需的参考类型')
    return
  }
  // 仅消费预检判定。JM 引用固定平台版本，不使用通用预检返回的资产计划发单。
  const result = preflightGeneration(
    model,
    {
      purpose: model.purpose,
      profileKey: model.profileKey,
      idempotencyKey: key,
      kind: 'video',
      parameters: scene.parameters,
      resolution: scene.resolution,
      aspectRatio: scene.aspectRatio,
      count: 1,
      references: scene.references.map((ref) => ({
        role: ref.role,
        assetId: ref.referenceId ?? ref.platformVersionId,
        versionId: ref.platformVersionId,
      })),
    },
    scene.references.map((ref) => ref.mediaType),
  )
  if (!result.ok) unsupported(result.failure.message)
}

export function assertReserveVideo(
  model: ModelCapabilityView,
  task: JmTaskRecord,
  index: number,
  resolution: JmResolution,
  key: string,
) {
  if (!model.generation) return
  assertJmVideo(model)
  assertVideoSegment(model.generation, resolution, minimumReferences(task, index))
  const record = task.generationState?.records.find((entry) => entry.budgetRequestKey === key)
  if (record) assertVideoPlan(model, record, record.modelIdempotencyKey)
}

function assertDuration(model: ModelCapabilityView, row: JmBudgetRowView) {
  const field = model.parameters.durationSec
  if (
    field?.type === 'integer' &&
    (row.duration < (field.min ?? 0) || row.duration > (field.max ?? Infinity))
  )
    unsupported('本段时长超出所选模型档案范围')
}
