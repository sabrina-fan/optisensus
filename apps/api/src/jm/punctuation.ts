export const PUNCTUATION_WARNING_GARBLED =
  '原稿含乱码或异常标点，未继续叠加符号；请重新识别或回听后校正原稿。'
export const PUNCTUATION_WARNING_UNRELIABLE = '识别原稿没有标点，未找到可靠断句位置；请回听后补充句号再分段。'
export const PUNCTUATION_REASON_ADDED = '已辅助补逗号和句号，请回听确认断句'
export const PUNCTUATION_REASON_PERIOD = '已辅助补句号，请回听确认断句'
export const PUNCTUATION_PREVIEW_NOTE = '已辅助补标点，仅调整标点、未改字词；请回听确认断句。'

const EDITABLE_PUNCTUATION = new Set(['，', '。', '！', '？', '、', '；', '：', ',', '.', '!', '?', ';', ':'])
const TERMINATORS = new Set(['。', '！', '？', '!', '?'])
const COMMA_LIKE = new Set(['，', ','])
const CLAUSE_PUNCTUATION = new Set(['，', ',', '、', '；', ';', '：', ':'])

export type PunctuationSegment = {
  text: string
  startMs: number | null
  endMs: number | null
}

type PunctuationChange = {
  position: number
  from: string
  to: string
  startMs: number | null
  endMs: number | null
  reason: string
}

export type PunctuationResult = {
  text: string
  changed: boolean
  note: string
  changes: PunctuationChange[]
  warning: string | null
}

type Builder = {
  parts: string[]
  length: number
  changes: PunctuationChange[]
  startMs: number | null
  endMs: number | null
}

type Chunk = { content: string; terminator: string }

function pushText(builder: Builder, value: string): void {
  if (value.length === 0) return
  builder.parts.push(value)
  builder.length += value.length
}

function pushChange(builder: Builder, from: string, to: string, reason: string): void {
  const position = builder.length
  builder.changes.push({
    position,
    from,
    to,
    startMs: builder.startMs,
    endMs: builder.endMs,
    reason,
  })
  builder.parts.push(to)
  builder.length += to.length
}

function isSpace(character: string): boolean {
  return /\s/u.test(character)
}

function isEditable(character: string): boolean {
  return EDITABLE_PUNCTUATION.has(character)
}

export function stripEditablePunctuation(text: string): string {
  let result = ''
  for (const character of text) {
    if (!isEditable(character)) result += character
  }
  return result
}

function spokenCount(text: string): number {
  let count = 0
  for (const character of text) {
    if (!isSpace(character) && !isEditable(character)) count += 1
  }
  return count
}

function hasAnyPunctuation(text: string): boolean {
  for (const character of text) {
    if (isEditable(character)) return true
  }
  return false
}

function hasControlCharacter(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    if (code === 0x7f) return true
    if (code < 0x20 && character !== '\n' && character !== '\r' && character !== '\t') return true
  }
  return false
}

function hasAbnormalPunctuation(text: string): boolean {
  if (text.includes('\uFFFD') || /[﹔﹕〃]/u.test(text)) return true
  if (/[,，]{3,}|[。！？!?]{3,}/u.test(text)) return true
  return hasControlCharacter(text)
}

function splitChunks(text: string): Chunk[] {
  const chunks: Chunk[] = []
  let buffer = ''
  for (const character of text) {
    if (TERMINATORS.has(character) || character === '\n') {
      chunks.push({ content: buffer, terminator: character })
      buffer = ''
    } else {
      buffer += character
    }
  }
  if (buffer.length > 0) chunks.push({ content: buffer, terminator: '' })
  return chunks
}

function trailingSpaceStart(text: string): number {
  let index = text.length
  while (index > 0 && isSpace(text[index - 1] ?? '')) index -= 1
  return index
}

function hasFollowingSpeech(text: string, from: number): boolean {
  for (let index = from; index < text.length; index += 1) {
    const character = text[index] ?? ''
    if (!isSpace(character) && !isEditable(character)) return true
  }
  return false
}

type ScanState = { spoken: number; capacity: number; builder: Builder }

function pushPunctuationScanChar(state: ScanState, character: string, index: number, content: string): void {
  if (COMMA_LIKE.has(character)) {
    if (state.spoken >= state.capacity && hasFollowingSpeech(content, index + 1)) {
      pushChange(state.builder, character, '。', PUNCTUATION_REASON_PERIOD)
      state.spoken = 0
      return
    }
    if (character === ',') pushChange(state.builder, ',', '，', PUNCTUATION_REASON_ADDED)
    else pushText(state.builder, character)
    return
  }
  pushText(state.builder, character)
  if (isEditable(character) && !COMMA_LIKE.has(character)) state.spoken = 0
  else if (!isSpace(character)) state.spoken += 1
}

function processPunctuatedCore(builder: Builder, core: string, capacity: number): void {
  const state: ScanState = { spoken: 0, capacity, builder }
  for (let index = 0; index < core.length; index += 1) {
    pushPunctuationScanChar(state, core[index] ?? '', index, core)
  }
}

function finishTrailing(
  builder: Builder,
  core: string,
  tail: string,
  hasTerminator: boolean,
  capacity: number,
): void {
  const last = core[core.length - 1] ?? ''
  if (hasTerminator) {
    processPunctuatedCore(builder, core, capacity)
    pushText(builder, tail)
    return
  }
  if (CLAUSE_PUNCTUATION.has(last)) {
    processPunctuatedCore(builder, core.slice(0, -1), capacity)
    pushChange(builder, last, '。', PUNCTUATION_REASON_PERIOD)
    pushText(builder, tail)
    return
  }
  processPunctuatedCore(builder, core, capacity)
  pushChange(builder, '', '。', PUNCTUATION_REASON_ADDED)
  pushText(builder, tail)
}

function processWhitespaceClauses(builder: Builder, content: string, hasTerminator: boolean): void {
  const parts = content.split(/(\s+)/u).filter((part) => part.length > 0)
  const spokenParts = parts.filter((part) => !isSpace(part[0] ?? '') && spokenCount(part) > 0).length
  let seen = 0
  for (const part of parts) {
    if (isSpace(part[0] ?? '')) {
      pushText(builder, part)
      continue
    }
    pushText(builder, part)
    if (spokenCount(part) === 0) continue
    seen += 1
    if (seen < spokenParts) pushChange(builder, '', '，', PUNCTUATION_REASON_ADDED)
    else if (!hasTerminator) pushChange(builder, '', '。', PUNCTUATION_REASON_ADDED)
  }
}

function processPunctuatedChunk(
  builder: Builder,
  content: string,
  terminator: string,
  capacity: number,
): void {
  const cut = trailingSpaceStart(content)
  const core = content.slice(0, cut)
  const tail = content.slice(cut)
  finishTrailing(builder, core, tail, terminator.length > 0, capacity)
}

function processChunk(builder: Builder, chunk: Chunk, capacity: number): 'ok' | 'unreliable' {
  const { content, terminator } = chunk
  const spoken = spokenCount(content)
  if (spoken === 0) {
    pushText(builder, content)
    pushText(builder, terminator)
    return 'ok'
  }
  const hasTerminator = terminator.length > 0
  if (!hasAnyPunctuation(content)) {
    if (hasTerminator) {
      pushText(builder, content)
      pushText(builder, terminator)
      return 'ok'
    }
    if (spoken >= 15) {
      if (!/\s/u.test(content)) return 'unreliable'
      processWhitespaceClauses(builder, content, false)
      return 'ok'
    }
    const cut = trailingSpaceStart(content)
    pushText(builder, content.slice(0, cut))
    pushChange(builder, '', '。', PUNCTUATION_REASON_ADDED)
    pushText(builder, content.slice(cut))
    return 'ok'
  }
  processPunctuatedChunk(builder, content, terminator, capacity)
  pushText(builder, terminator)
  return 'ok'
}

function processSegment(
  builder: Builder,
  segment: PunctuationSegment,
  capacity: number,
): 'ok' | 'unreliable' {
  builder.startMs = segment.startMs
  builder.endMs = segment.endMs
  for (const chunk of splitChunks(segment.text)) {
    if (processChunk(builder, chunk, capacity) === 'unreliable') return 'unreliable'
  }
  return 'ok'
}

function capacityOf(speed: number | undefined): number {
  const value = typeof speed === 'number' && Number.isFinite(speed) && speed > 0 ? speed : 6
  return Math.max(1, Math.floor(value * 30))
}

function normalizedSegments(script: string, segments: readonly PunctuationSegment[] | undefined) {
  if (segments === undefined || segments.length === 0) {
    return [{ text: script, startMs: null, endMs: null }]
  }
  if (segments.map((segment) => segment.text).join('') !== script) {
    return [{ text: script, startMs: null, endMs: null }]
  }
  return segments
}

export function restorePunctuation(
  script: string,
  options: { segments?: readonly PunctuationSegment[]; speed?: number } = {},
): PunctuationResult {
  const unchanged = (warning: string | null): PunctuationResult => ({
    text: script,
    changed: false,
    note: warning ?? '',
    changes: [],
    warning,
  })
  if (hasAbnormalPunctuation(script)) return unchanged(PUNCTUATION_WARNING_GARBLED)
  const capacity = capacityOf(options.speed)
  const builder: Builder = {
    parts: [],
    length: 0,
    changes: [],
    startMs: null,
    endMs: null,
  }
  for (const segment of normalizedSegments(script, options.segments)) {
    if (processSegment(builder, segment, capacity) === 'unreliable') {
      return unchanged(PUNCTUATION_WARNING_UNRELIABLE)
    }
  }
  const text = builder.parts.join('')
  if (stripEditablePunctuation(text) !== stripEditablePunctuation(script)) {
    return unchanged(null)
  }
  return {
    text,
    changed: builder.changes.length > 0,
    note: builder.changes.length > 0 ? PUNCTUATION_PREVIEW_NOTE : '',
    changes: builder.changes,
    warning: null,
  }
}
