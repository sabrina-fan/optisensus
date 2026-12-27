import { videoProperties, videoQuestion } from './video-analysis-input.js'
import {
  checkProperties,
  renderProperties,
  remakeProperties,
  checkFiles,
  renderScenes,
  remakeScenes,
} from './media-scenes.js'
import {
  generationKind,
  generationArgs,
  generationSources,
  generationProperties,
} from './generation-fields.js'
import { assistantFail } from './errors.js'
import { fields, identifier, invalidMedia, deniedMedia } from './media-fields.js'
export { fields, identifier, invalidMedia, deniedMedia }
import type { AssistantToolCall, AssistantToolDefinition, AssistantToolContext } from './types.js'

type Data = Record<string, unknown>
const nodeId = { type: 'string', minLength: 1, maxLength: 128 }
function definition(
  name: string,
  description: string,
  properties: Data,
  required: string[],
): AssistantToolDefinition {
  return {
    name,
    kind: 'write',
    description: description + '。仅提出请求，须用户单独确认；每轮限一项。',
    parameters: { type: 'object', additionalProperties: false, properties, required },
  }
}
const generationRequired = ['prompt', 'sourceNodeIds']
export const mediaDefinitions = [
  definition(
    'generate_image',
    '创建图片。prompt 使用完整定稿，来源按引用顺序传入，独立生成使用空数组',
    generationProperties.image,
    generationRequired,
  ),
  definition(
    'edit_image',
    '编辑图片。至少引用一张已授权图片，按来源顺序传入编辑依据',
    generationProperties.image,
    generationRequired,
  ),
  definition(
    'generate_video',
    '按完整定稿生成一条视频。引用保序，只有用户明确要求时才填写声音和时长',
    generationProperties.video,
    generationRequired,
  ),
  definition(
    'generate_audio',
    '生成旁白。prompt 只含朗读正文，演绎说明放 instructions，独立生成使用空数组',
    generationProperties.audio,
    generationRequired,
  ),
  definition(
    'analyze_video',
    '按问题分析已授权视频画面。起止毫秒须成对，普通每秒采样，最多32秒，detailed 精细每半秒采样，最多16秒。长片请指定区间',
    videoProperties,
    ['nodeId', 'question'],
  ),
  definition('popost_get_project', '读取已确认的画布工程节点的分镜、声音和素材状态', { nodeId }, ['nodeId']),
  definition(
    'popost_render',
    '创建静音或使用已有音轨的可编辑工程并渲染，提议加入工程节点',
    renderProperties,
    ['title', 'format', 'scenes'],
  ),
  definition('popost_remake', '按已分析镜头逐一保存复刻草案，仍须用户复核', remakeProperties, [
    'referenceNodeId',
    'scenes',
  ]),
  definition('hypit_build_svml', '只校验声明式 SVML 项目，图片在确认时绑定', checkProperties, [
    'entryFile',
    'files',
    'checkOnly',
  ]),
  definition(
    'hypit_media_inspect',
    '读取项目视频参数或切点',
    {
      nodeId,
      action: { type: 'string', enum: ['probe', 'boundaries'] },
      rate: { type: 'integer' },
      threshold: { type: 'number' },
    },
    ['nodeId', 'action'],
  ),
  definition('popost_capture_depth', '生成深度视频及运动轨迹并写回源画布', { nodeId }, ['nodeId']),
  definition('popost_analyze_reference', '分析项目参考视频镜头及运动，创建待复核计划', { nodeId }, [
    'nodeId',
  ]),
  definition(
    'hypit_transcribe_video',
    '对授权视频节点执行逐词时间戳转写',
    { nodeId, language: { type: 'string', maxLength: 12 } },
    ['nodeId'],
  ),
]
export function isMediaTool(name: unknown): name is string {
  return mediaDefinitions.some((tool) => tool.name === name)
}
function inspectArguments(args: Data) {
  if (args.action !== 'probe' && args.action !== 'boundaries') invalidMedia()
  fields(args, args.action === 'probe' ? ['nodeId', 'action'] : ['nodeId', 'action', 'rate', 'threshold'])
  inspectRate(args)
}
function inspectRate({ rate, threshold }: Data) {
  if (rate !== undefined && (typeof rate !== 'number' || !Number.isInteger(rate) || rate < 1 || rate > 60))
    invalidMedia()
  if (threshold !== undefined && (typeof threshold !== 'number' || threshold < 0 || threshold > 1))
    invalidMedia()
}
function validateArgs(name: string, args: Data) {
  if (name === 'analyze_video') return videoQuestion(args).nodeId
  if (name === 'hypit_media_inspect') {
    inspectArguments(args)
    return identifier(args.nodeId)
  }
  if (name === 'popost_capture_depth' || name === 'popost_analyze_reference')
    return identifier(fields(args, ['nodeId']).nodeId)
  if (name === 'hypit_transcribe_video') {
    fields(args, ['nodeId', 'language'])
    if (
      args.language !== undefined &&
      (typeof args.language !== 'string' || !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/u.test(args.language))
    )
      invalidMedia()
    return identifier(args.nodeId)
  }
  return invalidMedia()
}

export function mediaProposal(
  context: Pick<AssistantToolContext, 'document' | 'allowedTools' | 'allowedNodeIds'>,
  call: AssistantToolCall,
) {
  if (!context.allowedTools.has(call.name))
    return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '媒体工具未授权')
  const { name, arguments: args } = call
  const requireNode = (id: string, kinds: string[]) => {
    const node = context.document.nodes.find((item) => item.id === id)
    if (
      !context.allowedNodeIds.has(id) ||
      !node ||
      !kinds.includes(node.type) ||
      node.metadata.status !== 'success'
    )
      deniedMedia()
  }
  const kind = generationKind(name)
  if (kind) generationSources(context, name, generationArgs(kind, args))
  else if (name === 'hypit_build_svml') checkFiles(args)
  else if (name === 'popost_render') {
    renderScenes(args).forEach((scene) => {
      if (scene.media) requireNode(scene.media, ['image', 'video'])
      if (scene.audio) requireNode(scene.audio, ['audio'])
    })
  } else if (name === 'popost_remake') {
    for (const scene of remakeScenes(args)) {
      if (scene.media) requireNode(scene.media, ['image', 'video'])
    }
    requireNode(identifier(args.referenceNodeId), ['video'])
  } else if (name === 'popost_get_project') requireNode(identifier(fields(args, ['nodeId']).nodeId), ['text'])
  else requireNode(validateArgs(name, args), ['video'])
  return {
    callId: call.id,
    name: call.name,
    kind: 'write' as const,
    result: { status: 'awaiting_confirmation', arguments: call.arguments },
  }
}
