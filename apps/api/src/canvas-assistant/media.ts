import {
  hypitPermission,
  inspectName,
  inspectDefinition,
  permissionFor,
  isHypitOutput,
  outputPlan,
} from './hypit-policy.js'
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
const editImageProperties = {
  ...generationProperties.image,
  sourceNodeIds: {
    ...generationProperties.image.sourceNodeIds,
    description:
      '按本次实际直接来源的引用顺序传入；至少包含一张已授权且可用的图片，图片按数组顺序编号为图片1、图片2；文本可作语境但不占媒体编号',
  },
}
export const mediaDefinitions = [
  definition(
    'generate_image',
    '创建图片节点和来源连线的提案。sourceNodeIds 只放真实直接来源，独立生成必须传空数组；其中图片按数组顺序编号为图片1、图片2。count 是目标总张数',
    generationProperties.image,
    generationRequired,
  ),
  definition(
    'edit_image',
    '创建图片编辑节点和来源连线的提案；必须提供至少一个真实图片来源节点，图片按 sourceNodeIds 顺序编号。count 是目标总张数',
    editImageProperties,
    generationRequired,
  ),
  definition(
    'generate_video',
    '创建视频节点和来源连线的提案。sourceNodeIds 只放真实直接来源，独立生成必须传空数组；其中图片、视频、音频分别按各自顺序编号',
    generationProperties.video,
    generationRequired,
  ),
  definition(
    'generate_audio',
    '创建独立音频节点和来源连线的提案。prompt 是实际朗读文本，instructions 是音色/演绎说明；sourceNodeIds 只放真实直接来源，独立生成必须传空数组，当前只接受文本作者来源；不支持声音克隆或音频参考',
    generationProperties.audio,
    generationRequired,
  ),
  definition(
    'analyze_video',
    '分析真实视频节点的画面，传 nodeId 和 question。默认每 1 秒取一帧。用户要求精细拆解，或问题需要看构图、表情、字幕或动作细节时，传 detailed: true，每 0.5 秒取一帧。只把视频作为生成参考时无需调用。仅分析已授权视频，未授权时不要调用。未指定区间时省略 startMs 和 endMs，长片自动分散到含首尾的四个窗口稀疏取帧，无需用户手拆。仅在用户显式指定区间时传成对的起止毫秒，普通最多32秒，精细最多16秒。按切点和关键帧描述可见动作，不得推断未采样时段，不得声称覆盖全片。动作补查须用户单独允许，最多一次。同版本已授权转写仅作参考，不主动发起转写',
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
  return hypitPermission(name) || mediaDefinitions.some((tool) => tool.name === name)
}
export function mediaToolsFor(allowed: readonly string[]) {
  return mediaDefinitions.flatMap((tool) => {
    if (tool.name !== inspectName) return allowed.includes(tool.name) ? [tool] : []
    const definition = inspectDefinition(tool, allowed)
    return definition ? [definition] : []
  })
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
  if (
    hypitPermission(call.name) ||
    !context.allowedTools.has(permissionFor(call.name, call.arguments.action))
  )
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
  const output = isHypitOutput(name, args.action) ? outputPlan(args) : undefined
  validateProposal(context, name, args, requireNode, output)
  return receipt(call, output)
}
function validateProposal(
  context: Pick<AssistantToolContext, 'document' | 'allowedTools' | 'allowedNodeIds'>,
  name: string,
  args: Record<string, unknown>,
  requireNode: (id: string, kinds: string[]) => void,
  output?: ReturnType<typeof outputPlan>,
) {
  const kind = generationKind(name)
  if (output) requireNode(output.nodeId, ['video'])
  else if (kind) generationSources(context, name, generationArgs(kind, args))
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
}
function receipt(call: AssistantToolCall, output?: ReturnType<typeof outputPlan>) {
  return {
    callId: call.id,
    name: call.name,
    kind: 'write' as const,
    result: {
      status: 'awaiting_confirmation',
      arguments: call.arguments,
      ...(output ? { maxJobs: output.maxJobs, maxPages: output.maxPages } : {}),
    },
  }
}
