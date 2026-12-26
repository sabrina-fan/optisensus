import { isJsonValue } from '../mp-005-contract.ts'
import { hasExactKeys, isRecord, MP006_PATTERNS } from '../mp-006-contract.ts'
import type { ScriptPairingChoice, SpeechModelSelection } from './types.ts'

const SPEECH_TRANSCRIBE_PURPOSE = 'speech.transcribe'

const MAX_FILE_NAME = 255
const MAX_SCRIPT_CHARS = 20_000
const MAX_MANUSCRIPT_CHARS = 20_000
const MAX_SENTENCE_CHARS = 2_000
const MAX_SENTENCES = 500
const MAX_PARAMETER_JSON = 16_384
const SAFE_ID = /^[A-Za-z0-9._:-]{1,128}$/u

export type ParseResult<T> = { ok: true; value: T } | { ok: false }

type AddVideoBody = { assetId: string; versionId: string; fileName: string }
type AddScriptBody = { fileName: string; content: string }
type RenameScriptBody = { fileName: string }
type ChoiceBody = { choice: ScriptPairingChoice; scriptId?: string }
type ManuscriptBody = { text: string }
type TranscribeBody = { model: SpeechModelSelection; pairedScriptId?: string }
type CorrectionSentence = { index: number; text: string }
type CorrectionsBody = { sentences: CorrectionSentence[] }

const invalid = (): { ok: false } => ({ ok: false })

function hasManuscriptControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code === 0x7f) return true
    if (code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) return true
  }
  return false
}

function hasSentenceControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function nonEmptyId(value: unknown): string | undefined {
  return typeof value === 'string' && SAFE_ID.test(value) ? value : undefined
}

function fileNameValue(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_FILE_NAME) {
    return undefined
  }
  return value
}

export function parseAddVideoBody(body: unknown): ParseResult<AddVideoBody> {
  if (!isRecord(body) || !hasExactKeys(body, ['assetId', 'versionId', 'fileName'])) return invalid()
  const assetId = nonEmptyId(body.assetId)
  const versionId = nonEmptyId(body.versionId)
  const fileName = fileNameValue(body.fileName)
  if (assetId === undefined || versionId === undefined || fileName === undefined) return invalid()
  return { ok: true, value: { assetId, versionId, fileName } }
}

export function parseAddScriptBody(body: unknown): ParseResult<AddScriptBody> {
  if (!isRecord(body) || !hasExactKeys(body, ['fileName', 'content'])) return invalid()
  const fileName = fileNameValue(body.fileName)
  const content = body.content
  if (fileName === undefined || typeof content !== 'string' || content.length > MAX_SCRIPT_CHARS) {
    return invalid()
  }
  return { ok: true, value: { fileName, content } }
}

export function parseRenameScriptBody(body: unknown): ParseResult<RenameScriptBody> {
  if (!isRecord(body) || !hasExactKeys(body, ['fileName'])) return invalid()
  const fileName = fileNameValue(body.fileName)
  if (fileName === undefined) return invalid()
  return { ok: true, value: { fileName } }
}

export function parseChoiceBody(body: unknown): ParseResult<ChoiceBody> {
  if (!isRecord(body) || !hasExactKeys(body, ['choice'], ['scriptId'])) return invalid()
  const choice = body.choice
  if (choice === 'auto' || choice === 'none') {
    if (Object.hasOwn(body, 'scriptId')) return invalid()
    return { ok: true, value: { choice } }
  }
  if (choice === 'script') {
    const scriptId = nonEmptyId(body.scriptId)
    if (scriptId === undefined) return invalid()
    return { ok: true, value: { choice, scriptId } }
  }
  return invalid()
}

export function parseManuscriptBody(body: unknown): ParseResult<ManuscriptBody> {
  if (!isRecord(body) || !hasExactKeys(body, ['text'])) return invalid()
  const text = body.text
  if (typeof text !== 'string' || text.length > MAX_MANUSCRIPT_CHARS) return invalid()
  if (hasManuscriptControl(text)) return invalid()
  return { ok: true, value: { text } }
}

function speechModelSelection(value: unknown): SpeechModelSelection | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['purpose', 'profileKey', 'parameters'])) {
    return undefined
  }
  if (value.purpose !== SPEECH_TRANSCRIBE_PURPOSE) return undefined
  if (typeof value.profileKey !== 'string' || !MP006_PATTERNS.profileKey.test(value.profileKey)) {
    return undefined
  }
  const parameters = value.parameters
  if (!isRecord(parameters) || !isJsonValue(parameters)) return undefined
  if (JSON.stringify(parameters).length > MAX_PARAMETER_JSON) return undefined
  return { purpose: value.purpose, profileKey: value.profileKey, parameters }
}

export function parseTranscribeBody(body: unknown): ParseResult<TranscribeBody> {
  if (!isRecord(body) || !hasExactKeys(body, ['model'], ['pairedScriptId'])) return invalid()
  const model = speechModelSelection(body.model)
  if (model === undefined) return invalid()
  if (!Object.hasOwn(body, 'pairedScriptId')) return { ok: true, value: { model } }
  const pairedScriptId = nonEmptyId(body.pairedScriptId)
  if (!pairedScriptId) return invalid()
  return { ok: true, value: { model, pairedScriptId } }
}

function sentenceIndex(value: unknown, sentenceCount: number, seen: Set<number>): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return undefined
  if (value < 0 || value >= sentenceCount || seen.has(value)) return undefined
  return value
}

function correctionText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (text.length === 0 || text.length > MAX_SENTENCE_CHARS || hasSentenceControl(text)) {
    return undefined
  }
  return text
}

function correctionSentence(
  value: unknown,
  sentenceCount: number,
  seen: Set<number>,
): CorrectionSentence | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['index', 'text'])) return undefined
  const index = sentenceIndex(value.index, sentenceCount, seen)
  const text = correctionText(value.text)
  if (index === undefined || text === undefined) return undefined
  seen.add(index)
  return { index, text }
}

export function parseCorrectionsBody(body: unknown, sentenceCount: number): ParseResult<CorrectionsBody> {
  if (!isRecord(body) || !hasExactKeys(body, ['sentences'])) return invalid()
  const raw = body.sentences
  if (!Array.isArray(raw) || raw.length !== sentenceCount || sentenceCount > MAX_SENTENCES) {
    return invalid()
  }
  const seen = new Set<number>()
  const sentences: CorrectionSentence[] = []
  for (const item of raw) {
    const parsed = correctionSentence(item, sentenceCount, seen)
    if (parsed === undefined) return invalid()
    sentences.push(parsed)
  }
  sentences.sort((left, right) => left.index - right.index)
  return { ok: true, value: { sentences } }
}
