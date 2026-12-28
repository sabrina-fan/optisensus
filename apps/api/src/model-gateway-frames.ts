import { isRecord } from './mp-005-contract-base.js'
import type { ModelInvocationInput } from './mp-005-contract.js'

function object(properties: Record<string, unknown>, required = Object.keys(properties)) {
  return { type: 'object', properties, required, additionalProperties: false }
}
const detail = { type: 'string', minLength: 3, maxLength: 3000 }
const timestamp = { type: 'number' }
const motion = object({
  from: timestamp,
  to: timestamp,
  path: detail,
  easing: detail,
  transition: detail,
  adaptation: detail,
})
const report = object({
  composition: detail,
  typography: detail,
  palette: detail,
  material: detail,
  motions: { type: 'array', minItems: 2, maxItems: 24, items: motion },
})
const args = object({
  asset: { type: 'string', enum: ['video', 'reference'] },
  seconds: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'number', minimum: 0, maximum: 10800 } },
})

export function frameStudy(request: ModelInvocationInput) {
  const { tools, responseFormat } = request.input
  if (request.purpose !== 'text.generate' || responseFormat || !Array.isArray(tools) || tools.length !== 1)
    return
  const tool: unknown = tools[0]
  if (!isRecord(tool) || tool.name !== 'shotcraft_video_frames') return
  const items = object({ name: { type: 'string', enum: [tool.name] }, arguments: args })
  const schema = object({ frameCalls: { type: 'array', maxItems: 8, items }, report }, ['frameCalls'])
  return { type: 'json_schema' as const, name: 'cy_frame_study', schema }
}
