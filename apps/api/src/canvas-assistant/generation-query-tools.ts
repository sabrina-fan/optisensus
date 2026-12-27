import type { AssistantToolDefinition } from './types.js'
export const taskQueries = ['get_generation_task', 'get_media_task_status']
const definitions: AssistantToolDefinition[] = [
  {
    name: 'get_generation_config',
    kind: 'read',
    description: '查询本人可用的生成档案和参数范围。空列表表示不可用。仅与生成查询同批。',
    parameters: { type: 'object', properties: {}, additionalProperties: false, required: [] },
  },
  ...taskQueries.map((name) => ({
    name,
    kind: 'read' as const,
    description: '查授权媒体节点的本地任务回执。unknown 表示无法核验，不得据此重试。仅与生成查询同批。',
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
