import { parseCanvasDocument, type CanvasDocument } from '../canvas/index.js'
import { isAssistantToolName } from '../canvas-assistant/index.js'
import { isJsonValue } from '../mp-005-contract.js'
import { EvaluationError, evaluationFail } from './errors.js'
import { sanitizeJson, sanitizeText } from './sanitize.js'

type RecordValue = Record<string, unknown>

type EvaluationMessage = { readonly role: 'user' | 'assistant'; readonly content: string }

type ParsedEvaluationCase = {
  readonly caseKey: string
  readonly messages: EvaluationMessage[]
  readonly criteria: string | null
  readonly document: CanvasDocument | null
  readonly contentApproved: true
}

export type ParsedEvaluationBatch = {
  readonly name: string
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
  readonly allowedTools: string[]
  readonly allowedNodeIds: string[]
  readonly exportApproved: boolean
  readonly cases: ParsedEvaluationCase[]
}

export type ParsedEvaluationReview = {
  readonly verdict: 'approved' | 'needs_revision'
  readonly score: number
  readonly comment: string
}

const identifierPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const purposePattern = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const profileKeyPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const BATCH_KEYS = [
  'name',
  'purpose',
  'profileKey',
  'parameters',
  'allowedTools',
  'allowedNodeIds',
  'exportApproved',
  'cases',
] as const
const CASE_KEYS = ['caseKey', 'contentApproved', 'criteria', 'messages', 'document'] as const
const REVIEW_KEYS = ['verdict', 'score', 'comment'] as const

function invalid(message = '请求参数不合法'): never {
  return evaluationFail('INVALID_EVALUATION_INPUT', message, 400)
}

function recordOf(value: unknown): RecordValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid()
  return value as RecordValue
}

function exactRecord(value: unknown, allowed: readonly string[], required: readonly string[]): RecordValue {
  const record = recordOf(value)
  if (Object.keys(record).some((key) => !allowed.includes(key))) invalid()
  if (!required.every((key) => Object.hasOwn(record, key))) invalid()
  return record
}

function boundedText(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) invalid()
  if (min > 0 && value.trim().length === 0) invalid()
  return value
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !identifierPattern.test(value)) invalid()
  return value
}

function uniqueStrings(value: unknown, max: number, check: (item: unknown) => boolean): string[] {
  if (!Array.isArray(value) || value.length > max) invalid()
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !check(item) || seen.has(item)) invalid()
    seen.add(item)
    result.push(item)
  }
  return result
}

function parseParameters(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid()
  if (!isJsonValue(value)) invalid()
  const record = value as Record<string, unknown>
  if (JSON.stringify(record).length > 16_384) invalid()
  return sanitizeJson(record) as Record<string, unknown>
}

function parseAllowedTools(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 32) invalid()
  return uniqueStrings(value, 32, (item) => isAssistantToolName(item))
}

function parseAllowedNodes(value: unknown): string[] {
  if (value === undefined) return []
  return uniqueStrings(value, 100, (item) => typeof item === 'string' && identifierPattern.test(item))
}

function parseMessage(value: unknown): EvaluationMessage {
  const record = exactRecord(value, ['role', 'content'], ['role', 'content'])
  if (record.role !== 'user' && record.role !== 'assistant') invalid()
  const content = boundedText(record.content, 1, 4000)
  return { role: record.role, content: sanitizeText(content) }
}

function parseMessages(value: unknown): EvaluationMessage[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) invalid()
  return value.map(parseMessage)
}

function parseDocument(value: unknown): CanvasDocument | null {
  if (value === undefined) return null
  try {
    const document = parseCanvasDocument(value)
    return sanitizeJson(document) as CanvasDocument
  } catch {
    return invalid('评测画布文档不合法')
  }
}

function parseCase(value: unknown): ParsedEvaluationCase {
  const record = exactRecord(value, CASE_KEYS, ['caseKey', 'contentApproved', 'messages'])
  if (record.contentApproved !== true) {
    if (record.contentApproved === false) {
      return evaluationFail('EVALUATION_CONTENT_NOT_APPROVED', '评测样例内容未获批准', 400)
    }
    return invalid()
  }
  if (
    Object.hasOwn(record, 'criteria') &&
    (typeof record.criteria !== 'string' || record.criteria.length > 500)
  ) {
    invalid()
  }
  const criteria =
    typeof record.criteria === 'string' ? sanitizeText(boundedText(record.criteria, 0, 500)) : null
  return {
    caseKey: identifier(record.caseKey),
    contentApproved: true,
    messages: parseMessages(record.messages),
    criteria,
    document: parseDocument(record.document),
  }
}

function parseCases(value: unknown): ParsedEvaluationCase[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) invalid()
  const cases = value.map(parseCase)
  if (new Set(cases.map((item) => item.caseKey)).size !== cases.length) invalid()
  return cases
}

function parsePurpose(value: unknown): string {
  if (typeof value !== 'string' || !purposePattern.test(value)) invalid()
  return value
}

function parseProfileKey(value: unknown): string {
  if (typeof value !== 'string' || !profileKeyPattern.test(value)) invalid()
  return value
}

function parseExportApproved(value: unknown): boolean {
  if (value === undefined) return false
  if (typeof value !== 'boolean') invalid()
  return value
}

export function parseEvaluationBatchBody(body: unknown): ParsedEvaluationBatch {
  const record = exactRecord(body, BATCH_KEYS, [
    'name',
    'purpose',
    'profileKey',
    'parameters',
    'allowedTools',
    'cases',
  ])
  return {
    name: boundedText(record.name, 1, 200),
    purpose: parsePurpose(record.purpose),
    profileKey: parseProfileKey(record.profileKey),
    parameters: parseParameters(record.parameters),
    allowedTools: parseAllowedTools(record.allowedTools),
    allowedNodeIds: parseAllowedNodes(record.allowedNodeIds),
    exportApproved: parseExportApproved(record.exportApproved),
    cases: parseCases(record.cases),
  }
}

export function parseEvaluationReviewBody(body: unknown): ParsedEvaluationReview {
  const record = exactRecord(body, REVIEW_KEYS, ['verdict', 'score'])
  const verdict = record.verdict
  if (verdict !== 'approved' && verdict !== 'needs_revision') invalid()
  const score = record.score
  if (typeof score !== 'number' || !Number.isSafeInteger(score) || score < 0 || score > 5) invalid()
  const comment = Object.hasOwn(record, 'comment') ? record.comment : ''
  if (typeof comment !== 'string' || comment.length > 2000) invalid()
  return { verdict, score, comment: sanitizeText(comment) }
}

export function parseEmptyEvaluationBody(body: unknown): void {
  if (body === undefined || body === null) return
  if (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length > 0) invalid()
  if (body instanceof EvaluationError) invalid()
}
