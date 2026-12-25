import { createHash } from 'node:crypto'
import { ManuscriptError } from './errors.ts'
import { codePointLength, secondsOf } from './numbers.ts'
import { splitParagraphs } from './punctuation.ts'
import {
  MANUSCRIPT_MAX_CUE_CHARS,
  MANUSCRIPT_MAX_CUES,
  MANUSCRIPT_MAX_FILE_BYTES,
  MANUSCRIPT_MAX_FPS,
  MANUSCRIPT_MAX_FRAMES,
  MANUSCRIPT_MAX_TEXT_CHARS,
  type CueInput,
  type FinalCueInput,
  type ManuscriptCue,
  type ManuscriptFormat,
  type ManuscriptParsedBy,
  type ManuscriptSource,
  type ManuscriptSourceInput,
  type ManuscriptTimeline,
  type ManuscriptTimelineInput,
  type RecognizeCue,
} from './types.ts'

const FORMATS = new Set<ManuscriptFormat>(['docx', 'txt', 'md', 'paste'])
const CUE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/u

function hasControlChar(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

export function validateTimeline(input: ManuscriptTimelineInput): ManuscriptTimeline {
  const { fps, frameCount } = input
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 1 || fps > MANUSCRIPT_MAX_FPS) {
    throw new ManuscriptError('MANUSCRIPT_TIMELINE_INVALID', '时间线参数不合法')
  }
  if (
    typeof frameCount !== 'number' ||
    !Number.isSafeInteger(frameCount) ||
    frameCount < 1 ||
    frameCount > MANUSCRIPT_MAX_FRAMES
  ) {
    throw new ManuscriptError('MANUSCRIPT_TIMELINE_INVALID', '时间线参数不合法')
  }
  return { fps, frameCount, durationSeconds: secondsOf(frameCount, fps) }
}

export function validateSourceText(raw: string): string {
  if (raw.includes('\u0000') || codePointLength(raw) > MANUSCRIPT_MAX_TEXT_CHARS) {
    throw new ManuscriptError('MANUSCRIPT_TEXT_INVALID', '请提供有文字的文案，每条最多 4 万字。')
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    throw new ManuscriptError('MANUSCRIPT_TEXT_INVALID', '请提供有文字的文案，每条最多 4 万字。')
  }
  return trimmed
}

function validateFormat(format: string, parsedBy: string): [ManuscriptFormat, ManuscriptParsedBy] {
  if (!FORMATS.has(format as ManuscriptFormat)) {
    throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '请求参数不合法')
  }
  if (format === 'paste' ? parsedBy !== 'paste' : parsedBy !== 'browser') {
    throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '请求参数不合法')
  }
  return [format as ManuscriptFormat, parsedBy as ManuscriptParsedBy]
}

function validateFileName(fileName: string): string {
  const trimmed = fileName.trim()
  if (trimmed.length === 0 || trimmed.length > 255 || hasControlChar(trimmed)) {
    throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '请求参数不合法')
  }
  return trimmed
}

export function validateSource(input: ManuscriptSourceInput): ManuscriptSource {
  const [format, parsedBy] = validateFormat(input.format, input.parsedBy)
  const fileName = validateFileName(input.fileName)
  const { byteSize } = input
  if (
    typeof byteSize !== 'number' ||
    !Number.isSafeInteger(byteSize) ||
    byteSize <= 0 ||
    byteSize > MANUSCRIPT_MAX_FILE_BYTES
  ) {
    throw new ManuscriptError('MANUSCRIPT_FILE_SIZE_INVALID', '文案文件为空或超过 12 MB。')
  }
  const text = validateSourceText(input.text)
  const digest = createHash('sha256').update(text, 'utf8').digest('hex')
  return {
    format,
    fileName,
    byteSize,
    parsedBy,
    digest,
    charCount: codePointLength(text),
    text,
    paragraphs: splitParagraphs(text),
  }
}

function validateCueText(raw: string): string {
  if (hasControlChar(raw)) {
    throw new ManuscriptError('MANUSCRIPT_CUE_INVALID', '校对字幕不合法')
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0 || codePointLength(trimmed) > MANUSCRIPT_MAX_CUE_CHARS) {
    throw new ManuscriptError('MANUSCRIPT_CUE_INVALID', '校对字幕不合法')
  }
  return trimmed
}

function cueIdOf(input: CueInput, index: number, used: Set<string>): string {
  const id = input.id ?? `cue_${index + 1}`
  if (!CUE_ID_PATTERN.test(id) || used.has(id)) {
    throw new ManuscriptError('MANUSCRIPT_CUE_INVALID', '校对字幕不合法')
  }
  used.add(id)
  return id
}

function cueSpanValid(fromFrame: number, toFrame: number, frameCount: number): boolean {
  return (
    typeof fromFrame === 'number' &&
    typeof toFrame === 'number' &&
    Number.isSafeInteger(fromFrame) &&
    Number.isSafeInteger(toFrame) &&
    fromFrame >= 0 &&
    toFrame > fromFrame &&
    toFrame <= frameCount
  )
}

export function normalizeRecognizedCues(
  inputs: readonly CueInput[],
  timeline: ManuscriptTimeline,
): RecognizeCue[] {
  if (inputs.length > MANUSCRIPT_MAX_CUES) {
    throw new ManuscriptError('MANUSCRIPT_CUE_INVALID', '校对字幕不合法')
  }
  const used = new Set<string>()
  const result: RecognizeCue[] = []
  for (let index = 0; index < inputs.length; index += 1) {
    const input = inputs[index]
    if (!input) continue
    const { fromFrame, toFrame, text } = input
    if (!cueSpanValid(fromFrame, toFrame, timeline.frameCount)) {
      throw new ManuscriptError('MANUSCRIPT_CUE_INVALID', '校对字幕不合法')
    }
    if (typeof text !== 'string') {
      throw new ManuscriptError('MANUSCRIPT_CUE_INVALID', '校对字幕不合法')
    }
    const id = cueIdOf(input, index, used)
    result.push({ id, fromFrame, toFrame, text: validateCueText(text) })
  }
  return result
}

export function applyFinalCues(
  recognized: readonly RecognizeCue[],
  autoTexts: readonly string[],
  finals: readonly FinalCueInput[],
): ManuscriptCue[] {
  const known = new Set(recognized.map((cue) => cue.id))
  const overrides = new Map<string, string>()
  for (const final of finals) {
    if (!known.has(final.id) || overrides.has(final.id) || typeof final.text !== 'string') {
      throw new ManuscriptError('MANUSCRIPT_CUE_INVALID', '校对字幕不合法')
    }
    overrides.set(final.id, validateCueText(final.text))
  }
  return recognized.map((cue, index) => {
    const autoText = autoTexts[index] ?? cue.text
    const text = overrides.get(cue.id) ?? autoText
    return {
      id: cue.id,
      fromFrame: cue.fromFrame,
      toFrame: cue.toFrame,
      heardText: cue.text,
      autoText,
      text,
      corrected: autoText !== cue.text,
      edited: text !== autoText,
    }
  })
}
