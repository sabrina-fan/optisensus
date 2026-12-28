import type { AssistantToolDefinition } from './types.js'
export const taskQueries = ['get_generation_task', 'get_media_task_status']
const definitions: AssistantToolDefinition[] = [
  {
    name: 'get_generation_config',
    kind: 'read',
    description:
      '用户询问模型、比例、尺寸、时长、声音或模型能力时，查询本人已授权且已发布的档案及参数范围；空列表表示不可用。imageCount 是默认张数，不是上限；autoGenerateMedia 恒为 false，媒体写入仍须单独确认，每次费用也须用户明确确认。未返回的档案参数不得猜测。仅与生成查询同批。',
    parameters: { type: 'object', properties: {}, additionalProperties: false, required: [] },
  },
  ...taskQueries.map((name) => ({
    name,
    kind: 'read' as const,
    description:
      (name === 'get_generation_task'
        ? '读取指定媒体节点的真实生成任务状态。'
        : '读取图片、视频或音频节点的生成状态。') +
      '用户询问生成进度、说“继续/下一步”，或准备依赖图片、视频或音频时，先查询授权媒体节点的本地任务回执；只按当前真实回执判断，不沿用历史状态。unknown 表示无法核验，不得据此重试或推测成功。仅与生成查询同批。',
    parameters: {
      type: 'object',
      properties: { nodeId: { type: 'string', minLength: 1, maxLength: 128 } },
      additionalProperties: false,
      required: ['nodeId'],
    },
  })),
]
export function isGenerationQuery(name: string) {
  return definitions.some((d) => d.name === name)
}
export function generationQueries(allowed: readonly string[]) {
  return definitions.filter((d) => allowed.includes(d.name))
}
