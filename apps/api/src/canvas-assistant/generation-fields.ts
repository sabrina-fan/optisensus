import { maxContextNodes } from './catalog.js'
import { deniedMedia, fields, identifier, invalidMedia } from './media-fields.js'
import type { AssistantToolContext } from './types.js'

export type GenerationKind = 'image' | 'video' | 'audio'
export type GenerationArgs = {
  prompt: string
  sourceNodeIds: string[]
  title?: string
  size?: string
  count?: number
  seconds?: number
  generateAudio?: boolean
  voice?: string
  instructions?: string
}

const text = { type: 'string', minLength: 1 }
const common = (prompt: string, sourceNodeIds: string) => ({
  prompt: { ...text, description: prompt },
  title: text,
  sourceNodeIds: {
    type: 'array',
    items: { type: 'string' },
    maxItems: maxContextNodes,
    description: sourceNodeIds,
  },
})
const imagePrompt =
  '使用完整定稿提示词；引用媒体来源时按编号写明职责并保留顺序，文本节点可作语境但不占媒体编号'
const imageSources =
  '按本次实际直接来源的引用顺序传入；文本不占媒体编号，图片按数组顺序编号为图片1、图片2；独立生成必须传空数组 []，不得省略或沿用历史选择'
const imageCount =
  '本次目标总张数（1–15，默认 1），不是单笔上限。所选档案单笔上限较低时，只有用户在确认页明确选择逐张计费后才可拆分；不得自行拆成多次调用，也不得自动串单'
export const generationProperties = {
  image: {
    ...common(imagePrompt, imageSources),
    size: text,
    count: { type: 'integer', minimum: 1, maximum: 15, description: imageCount },
  },
  video: {
    ...common(
      '完整视频提示词，可包含多个内部镜头。有已确认定稿且用户未要求修改时，直接完整填入定稿，不得摘要、删减或另写一版；保留镜头顺序、时间区间、对白/旁白全文和资产引用说明。各镜头时长之和须等于本次视频总时长；不能将各镜统一改成默认 videoSeconds，也不因有分镜就强制拆成多个生成任务。',
      '按本次实际直接来源的引用顺序传入；文本不占媒体编号，图片、视频、音频分别按各自顺序编号，只放已授权且可用的直接来源；独立生成必须传空数组 []，不得省略',
    ),
    size: text,
    seconds: {
      type: 'integer',
      minimum: -1,
      maximum: 30,
      description:
        '本次视频任务的总时长（秒），不是每个内部镜头的时长。内部各镜头时长之和须等于本次视频总时长。按所选档案发布的 durationSec/duration 合法范围或枚举填写；省略时使用档案默认值，档案必填且无默认时必须提供，不得把默认值当成上限；-1 仅在档案明确支持智能时长时使用',
    },
    generateAudio: {
      type: 'boolean',
      description:
        '仅在用户明确要求本次启用视频音轨或整个视频静音时传入；其余情况省略，沿用所选档案的默认值。无背景音乐和无字幕要求写入 prompt',
    },
    model: {
      ...text,
      description: '仅兼容旧调用用于标注，不用于选择或覆盖本次模型；实际模型由所选已发布档案及锁定版本决定',
    },
  },
  audio: {
    ...common(
      '音频模型实际朗读的最终正文；音色、情绪和演绎说明须放入 instructions，不得混入正文，也不得改删用户已确认文本',
      '仅接受已授权文本节点作为作者来源并保序建线；不传图片、视频或音频参考，独立生成必须传空数组 []',
    ),
    voice: {
      ...text,
      description: '仅填写所选档案枚举中的音色；省略时使用档案默认音色，不得填写未发布音色',
    },
    instructions: {
      ...text,
      description:
        '仅当所选档案发布 instructions 参数时，填写音色与演绎说明；不得代替朗读正文，未发布该参数时不得传入',
    },
  },
}
export function generationKind(name: string): GenerationKind | undefined {
  switch (name) {
    case 'generate_image':
    case 'edit_image':
      return 'image'
    case 'generate_video':
      return 'video'
    case 'generate_audio':
      return 'audio'
    default:
      return undefined
  }
}
function stringField(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0') || /[\uD800-\uDFFF]/u.test(value))
    invalidMedia()
  return value
}
function optional(value: unknown) {
  return value === undefined ? undefined : stringField(value)
}
function numeric(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max || value === 0)
    invalidMedia()
  return value
}
function sourceIds(value: unknown) {
  if (!Array.isArray(value) || value.length > maxContextNodes) invalidMedia()
  const ids = value.map(identifier)
  if (new Set(ids).size !== ids.length) invalidMedia()
  return ids
}

function videoFields(result: GenerationArgs, raw: Record<string, unknown>) {
  // An older client may annotate a proposal. Only the user's pinned profile controls routing.
  if (raw.model !== undefined) stringField(raw.model)
  if (raw.seconds !== undefined) result.seconds = numeric(raw.seconds, -1, 30)
  if (raw.generateAudio !== undefined) {
    if (typeof raw.generateAudio !== 'boolean') invalidMedia()
    result.generateAudio = raw.generateAudio
  }
}
export function generationArgs(kind: GenerationKind, value: unknown): GenerationArgs {
  const data = fields(value, Object.keys(generationProperties[kind]))
  const result: GenerationArgs = {
    prompt: stringField(data.prompt),
    sourceNodeIds: sourceIds(data.sourceNodeIds),
  }
  for (const field of ['title', 'size', 'voice', 'instructions'] as const) {
    const v = optional(data[field])
    if (v !== undefined) result[field] = v
  }
  if (kind === 'video') videoFields(result, data)
  if (data.count !== undefined) result.count = numeric(data.count, 1, 15)
  return result
}

type Context = Pick<AssistantToolContext, 'allowedNodeIds' | 'document'>
export function generationSources(context: Context, name: string, args: GenerationArgs) {
  const nodes = new Map(context.document.nodes.map((n) => [n.id, n]))
  const sources = args.sourceNodeIds.map((id) => {
    const node = nodes.get(id)
    if (!context.allowedNodeIds.has(id) || !node) deniedMedia()
    if (node.type === 'text') return node
    if (!['image', 'panorama', 'video', 'audio'].includes(node.type) || node.metadata.status !== 'success')
      deniedMedia()
    return node
  })
  if (name === 'edit_image' && !sources.some((n) => n.type === 'image' || n.type === 'panorama'))
    invalidMedia()
  if (name === 'generate_audio' && sources.some((n) => n.type !== 'text')) invalidMedia()
  return sources
}
