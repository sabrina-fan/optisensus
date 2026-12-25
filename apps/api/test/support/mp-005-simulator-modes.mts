import type { SimModeOutcome, SimModeStatus, SimUsage } from './mp-005-simulator-types.mts'
import { invalidRequest, isRecord } from './mp-005-simulator-shared.mts'
import { depthOutcome, validateDepthShape } from './mp-005-simulator-depth.mts'
import { generationOutcome, validateGenerationShape } from './mp-005-simulator-generation.mts'

type RawToolCall = Record<string, unknown>

const STRUCTURED_USAGE: SimUsage = {
  inputTokens: 13,
  outputTokens: 5,
  totalTokens: 18,
  providerFeeMicros: 23,
}

const TOOLS_USAGE: SimUsage = {
  inputTokens: 17,
  outputTokens: 6,
  totalTokens: 23,
  providerFeeMicros: 31,
}

const OCR_USAGE: SimUsage = {
  inputTokens: 30,
  outputTokens: 12,
  totalTokens: 42,
  providerFeeMicros: 55,
}

const STREAM_USAGE: SimUsage = {
  inputTokens: 11,
  outputTokens: 7,
  totalTokens: 18,
  providerFeeMicros: 9,
}

function validConfidence(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function validateResponseFormat(value: unknown): void {
  if (!isRecord(value)) invalidRequest()
  if (value.type !== 'json_object' && value.type !== 'json_schema') invalidRequest()
  if (value.type === 'json_schema' && !isRecord(value.schema)) invalidRequest()
}

function validateToolDefinition(tool: unknown, names: Set<string>): void {
  if (!isRecord(tool)) invalidRequest()
  if (typeof tool.name !== 'string' || !isRecord(tool.parameters)) invalidRequest()
  if (names.has(tool.name)) invalidRequest()
  names.add(tool.name)
}

function validateTools(value: unknown): void {
  if (!Array.isArray(value) || value.length === 0 || value.length > 32) invalidRequest()
  const names = new Set<string>()
  for (const tool of value) validateToolDefinition(tool, names)
}

function validateOcrShape(value: unknown): void {
  if (!isRecord(value) || !isRecord(value.sample)) invalidRequest()
  if (typeof value.frameTimeMs !== 'number' || !Number.isSafeInteger(value.frameTimeMs)) {
    invalidRequest()
  }
  if (!validConfidence(value.minConfidence)) invalidRequest()
}

function validateModeShape(input: Record<string, unknown>): void {
  if (input.stream !== undefined && typeof input.stream !== 'boolean') invalidRequest()
  if (input.responseFormat !== undefined) validateResponseFormat(input.responseFormat)
  if (input.tools !== undefined) validateTools(input.tools)
  if (input.ocr !== undefined) validateOcrShape(input.ocr)
  if (input.depth !== undefined) validateDepthShape(input.depth)
  if (input.generation !== undefined) validateGenerationShape(input.generation)
}

const MODE_CONFLICTS: readonly (readonly [string, string])[] = [
  ['ocr', 'stream'],
  ['ocr', 'responseFormat'],
  ['ocr', 'tools'],
  ['ocr', 'depth'],
  ['ocr', 'generation'],
  ['depth', 'stream'],
  ['depth', 'responseFormat'],
  ['depth', 'tools'],
  ['depth', 'generation'],
  ['generation', 'stream'],
  ['generation', 'responseFormat'],
  ['generation', 'tools'],
  ['responseFormat', 'tools'],
  ['stream', 'tools'],
]

function selectedModes(input: Record<string, unknown>, stream: boolean): Set<string> {
  const modes = new Set<string>()
  if (stream) modes.add('stream')
  if (input.responseFormat !== undefined) modes.add('responseFormat')
  if (input.tools !== undefined) modes.add('tools')
  if (input.ocr !== undefined) modes.add('ocr')
  if (input.depth !== undefined) modes.add('depth')
  if (input.generation !== undefined) modes.add('generation')
  return modes
}

function validateModeCombination(input: Record<string, unknown>, stream: boolean): void {
  const modes = selectedModes(input, stream)
  if (MODE_CONFLICTS.some(([left, right]) => modes.has(left) && modes.has(right))) invalidRequest()
}

export function validateInvocationModes(input: Record<string, unknown>, streaming: boolean): void {
  validateModeShape(input)
  const stream = input.stream === true
  if (streaming !== stream) invalidRequest()
  validateModeCombination(input, stream)
}

function schemaProperties(schema: Record<string, unknown>): Record<string, unknown> {
  return isRecord(schema.properties) ? schema.properties : {}
}

function matchesRequired(schema: Record<string, unknown>, value: Record<string, unknown>): boolean {
  if (!Array.isArray(schema.required)) return true
  for (const key of schema.required) {
    if (typeof key === 'string' && !Object.hasOwn(value, key)) return false
  }
  return true
}

function matchesAdditional(schema: Record<string, unknown>, value: Record<string, unknown>): boolean {
  if (schema.additionalProperties !== false) return true
  const properties = schemaProperties(schema)
  return Object.keys(value).every((key) => Object.hasOwn(properties, key))
}

function matchesProperties(schema: Record<string, unknown>, value: Record<string, unknown>): boolean {
  const properties = schemaProperties(schema)
  return Object.entries(value).every(
    ([key, item]) => !Object.hasOwn(properties, key) || matchesSchema(properties[key], item),
  )
}

function matchesObject(schema: Record<string, unknown>, value: unknown): boolean {
  if (!isRecord(value)) return false
  return (
    matchesRequired(schema, value) && matchesAdditional(schema, value) && matchesProperties(schema, value)
  )
}

function matchesArray(schema: Record<string, unknown>, value: unknown): boolean {
  if (!Array.isArray(value)) return false
  if (typeof schema.minItems === 'number' && value.length < schema.minItems) return false
  return schema.items === undefined || value.every((item) => matchesSchema(schema.items, item))
}

function matchesStringSchema(schema: Record<string, unknown>, value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (typeof schema.minLength === 'number' && value.length < schema.minLength) return false
  return typeof schema.maxLength !== 'number' || value.length <= schema.maxLength
}

function matchesNumberType(type: unknown, value: unknown): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  return type !== 'integer' || Number.isSafeInteger(value)
}

function matchesPrimitiveType(type: unknown, value: unknown): boolean {
  if (type === 'integer' || type === 'number') return matchesNumberType(type, value)
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'null') return value === null
  return true
}

function matchesEnum(schema: Record<string, unknown>, value: unknown): boolean {
  return !Array.isArray(schema.enum) || schema.enum.includes(value)
}

function matchesNumberConstraints(schema: Record<string, unknown>, value: number): boolean {
  if (typeof schema.minimum === 'number' && value < schema.minimum) return false
  if (typeof schema.maximum === 'number' && value > schema.maximum) return false
  return matchesEnum(schema, value)
}

function matchesPrimitive(schema: Record<string, unknown>, value: unknown): boolean {
  if (!matchesPrimitiveType(schema.type, value)) return false
  if (typeof value === 'number') return matchesNumberConstraints(schema, value)
  return matchesEnum(schema, value)
}

function matchesSchema(schema: unknown, value: unknown): boolean {
  if (!isRecord(schema)) return true
  if (schema.type === 'object') return matchesObject(schema, value)
  if (schema.type === 'array') return matchesArray(schema, value)
  if (schema.type === 'string') return matchesStringSchema(schema, value)
  return matchesPrimitive(schema, value)
}

function outcome(
  status: SimModeStatus,
  output: unknown,
  usage: SimUsage | null,
  error: SimModeOutcome['error'] = null,
  stream: SimModeOutcome['stream'] = null,
): SimModeOutcome {
  return { status, output, usage, error, stream }
}

function invalidStructuredText(format: Record<string, unknown>): string {
  if (format.type === 'json_schema') return JSON.stringify({ title: '', items: [] })
  return JSON.stringify(['not-object'])
}

function styleProposalText(): string {
  return JSON.stringify({
    title: '参考片节奏提案',
    summary: '合成模型依据关键帧总结的节奏、配色与排版建议。',
    layoutKey: 'stage-dark',
    palette: ['#121417', '#f2efe9', '#7fb7be'],
    typography: '大字号标题配高对比副标题',
    motionNotes: ['主体缓慢推近', '字幕淡入并保持安全边距'],
    citations: [
      { frameIndex: 0, note: '首帧以暗场主体建立视觉重心' },
      { frameIndex: 2, note: '中段保持高对比字幕与安全边距' },
    ],
  })
}

function structuredText(modelId: string, format: Record<string, unknown>): string {
  if (modelId.includes('structured-badjson')) return 'not-json'
  if (modelId.includes('structured-invalid')) return invalidStructuredText(format)
  if (modelId.includes('style-proposal')) return styleProposalText()
  if (modelId.includes('structured-json')) {
    return JSON.stringify({ summary: '合成摘要', tags: ['合成'] })
  }
  return JSON.stringify({ title: '合成标题', items: [1, 2] })
}

function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function validStructured(parsed: unknown, format: Record<string, unknown>): boolean {
  if (parsed === undefined) return false
  if (format.type === 'json_object') return isRecord(parsed)
  if (format.type !== 'json_schema') return false
  return matchesSchema(format.schema, parsed)
}

function formatOutcome(modelId: string, input: Record<string, unknown>): SimModeOutcome {
  const format = isRecord(input.responseFormat) ? input.responseFormat : {}
  const text = structuredText(modelId, format)
  const parsed = parseJsonText(text)
  if (!validStructured(parsed, format)) {
    return outcome('failed', { text }, STRUCTURED_USAGE, {
      code: 'MODEL_STRUCTURED_OUTPUT_INVALID',
      retryable: false,
    })
  }
  return outcome('succeeded', { text, structured: parsed }, STRUCTURED_USAGE)
}

function normalizeToolCall(
  raw: RawToolCall,
  tools: readonly Record<string, unknown>[],
): Record<string, unknown> | undefined {
  const tool = tools.find((item) => item.name === raw.name)
  if (!tool) return undefined
  const parsed = typeof raw.arguments === 'string' ? parseJsonText(raw.arguments) : raw.arguments
  if (!isRecord(parsed)) return undefined
  if (!matchesSchema(tool.parameters, parsed)) return undefined
  return { id: 'call-1', name: raw.name, arguments: parsed }
}

function toolCallFor(modelId: string, firstName: string): RawToolCall {
  if (modelId.includes('tools-undeclared')) {
    return { id: 'call-1', name: 'unknown_tool', arguments: { title: '合成标题', count: 2 } }
  }
  if (modelId.includes('tools-badjson')) {
    return { id: 'call-1', name: firstName, arguments: 'not-json' }
  }
  if (modelId.includes('tools-invalid')) {
    return { id: 'call-1', name: firstName, arguments: { title: '', count: 'two' } }
  }
  return {
    id: 'call-1',
    name: firstName,
    arguments: JSON.stringify({ title: '合成标题', count: 2 }),
  }
}

function toolOutcome(modelId: string, input: Record<string, unknown>): SimModeOutcome {
  const tools = Array.isArray(input.tools) ? input.tools.filter(isRecord) : []
  const firstName = typeof tools[0]?.name === 'string' ? tools[0].name : ''
  const normalized = normalizeToolCall(toolCallFor(modelId, firstName), tools)
  if (normalized === undefined) {
    return outcome('failed', { text: '调用工具', toolCalls: [] }, TOOLS_USAGE, {
      code: 'MODEL_TOOL_ARGUMENTS_INVALID',
      retryable: false,
    })
  }
  return outcome('succeeded', { text: '调用工具', toolCalls: [normalized] }, TOOLS_USAGE)
}

function originValid(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x <= 1 && y <= 1
}

function extentValid(w: number, h: number): boolean {
  return w > 0 && h > 0
}

function boxFits(x: number, y: number, w: number, h: number): boolean {
  return x + w <= 1.000001 && y + h <= 1.000001
}

function validBoxNumbers(box: unknown): box is number[] {
  return (
    Array.isArray(box) &&
    box.length === 4 &&
    box.every((item) => typeof item === 'number' && Number.isFinite(item))
  )
}

function validBox(box: unknown): boolean {
  if (!validBoxNumbers(box)) return false
  const [x, y, w, h] = box as [number, number, number, number]
  if (!originValid(x, y) || !extentValid(w, h)) return false
  return boxFits(x, y, w, h)
}

function validOcrLine(line: unknown, frameTimeMs: number): boolean {
  if (!isRecord(line) || line.frameTimeMs !== frameTimeMs) return false
  if (typeof line.text !== 'string' || line.text.trim().length === 0) return false
  if (!validBox(line.box)) return false
  return validConfidence(line.confidence)
}

function validOcrLines(lines: unknown, frameTimeMs: number): boolean {
  if (!Array.isArray(lines) || lines.length > 200) return false
  return lines.every((line) => validOcrLine(line, frameTimeMs))
}

function missingOcr(frameTimeMs: number): Record<string, unknown> {
  return {
    frameTimeMs,
    lines: [{ frameTimeMs, text: '合成字幕', box: [0.1, 0.2, 0.3, 0.1] }],
  }
}

function badBoxOcr(frameTimeMs: number): Record<string, unknown> {
  return {
    frameTimeMs,
    lines: [{ frameTimeMs, text: '合成字幕', box: [0.9, 0.2, 0.3, 0.1], confidence: 0.92 }],
  }
}

function defaultOcr(frameTimeMs: number): Record<string, unknown> {
  return {
    frameTimeMs,
    lines: [
      { frameTimeMs, text: '合成字幕', box: [0.1, 0.2, 0.3, 0.1], confidence: 0.92 },
      { frameTimeMs, text: '第二句', box: [0.2, 0.5, 0.4, 0.12], confidence: 0.88 },
    ],
  }
}

function rawOcr(modelId: string, frameTimeMs: number): Record<string, unknown> {
  if (modelId.includes('ocr-missing')) return missingOcr(frameTimeMs)
  if (modelId.includes('ocr-badbox')) return badBoxOcr(frameTimeMs)
  if (modelId.includes('ocr-mismatch')) return { frameTimeMs: frameTimeMs + 1, lines: [] }
  if (modelId.includes('blank-frame')) return { frameTimeMs, lines: [] }
  return defaultOcr(frameTimeMs)
}

function ocrNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0
}

function ocrRawValid(raw: Record<string, unknown>, frameTimeMs: number): boolean {
  return raw.frameTimeMs === frameTimeMs && validOcrLines(raw.lines, frameTimeMs)
}

function hasLowConfidence(lines: unknown, minConfidence: number): boolean {
  if (!Array.isArray(lines)) return false
  return lines.some(
    (line) => isRecord(line) && typeof line.confidence === 'number' && line.confidence < minConfidence,
  )
}

function ocrOutcome(modelId: string, input: Record<string, unknown>): SimModeOutcome {
  const ocr = isRecord(input.ocr) ? input.ocr : {}
  const frameTimeMs = ocrNumber(ocr.frameTimeMs)
  const minConfidence = ocrNumber(ocr.minConfidence)
  const raw = rawOcr(modelId, frameTimeMs)
  if (!ocrRawValid(raw, frameTimeMs)) {
    return outcome('failed', null, OCR_USAGE, {
      code: 'MODEL_OCR_OUTPUT_INVALID',
      retryable: false,
    })
  }
  if (hasLowConfidence(raw.lines, minConfidence)) {
    return outcome('failed', null, OCR_USAGE, {
      code: 'MODEL_OCR_QUALITY_INSUFFICIENT',
      retryable: false,
    })
  }
  return outcome('succeeded', raw, OCR_USAGE)
}

function streamOutcome(modelId: string): SimModeOutcome {
  const interrupted = modelId.includes('stream-interrupt')
  const chunks = interrupted
    ? [{ index: 0, delta: '部分' }]
    : [
        { index: 0, delta: '合成' },
        { index: 1, delta: '字幕' },
      ]
  const text = chunks.map((chunk) => chunk.delta).join('')
  if (interrupted) {
    return outcome(
      'interrupted',
      { text, chunks },
      null,
      { code: 'MODEL_STREAM_INTERRUPTED', retryable: false },
      { complete: false, chunkCount: chunks.length },
    )
  }
  return outcome('succeeded', { text, chunks }, STREAM_USAGE, null, {
    complete: true,
    chunkCount: chunks.length,
  })
}

export function buildModeOutcome(
  input: Record<string, unknown>,
  modelId: string,
  parameters: Record<string, unknown> = {},
): SimModeOutcome | undefined {
  if (input.generation !== undefined) return generationOutcome(input, modelId, parameters)
  if (input.depth !== undefined) return depthOutcome(modelId, input, parameters)
  if (input.ocr !== undefined) return ocrOutcome(modelId, input)
  if (input.responseFormat !== undefined) return formatOutcome(modelId, input)
  if (input.tools !== undefined) return toolOutcome(modelId, input)
  if (input.stream === true) return streamOutcome(modelId)
  return undefined
}
