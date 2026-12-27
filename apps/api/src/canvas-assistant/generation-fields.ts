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
const common = {
  prompt: text,
  title: text,
  sourceNodeIds: { type: 'array', items: { type: 'string' }, maxItems: maxContextNodes },
}
export const generationProperties = {
  image: { ...common, size: text, count: { type: 'integer', minimum: 1, maximum: 15 } },
  video: {
    ...common,
    size: text,
    seconds: { type: 'integer', minimum: -1, maximum: 30 },
    generateAudio: { type: 'boolean' },
    model: text,
  },
  audio: { ...common, voice: text, instructions: text },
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
