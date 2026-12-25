import type { ScriptRatio, ScriptRow, ScriptRowSetting } from './types.ts'

export const SECONDS_INVALID_MESSAGE = '请填写 4 到 30 之间的整数秒数。'
const DIALOGUE_LONG_MESSAGE = '这条对白较长，请核对时长。'

const SEPARATOR = /^\s*-{3,}\s*$/u
const HEADER =
  /^\s*(?:#{1,5}\s*)?[【[]?(?:文案|脚本)\s*(?:[一二三四五六七八九十百零两]+|\d+)[】\]]?(?=[\s：:、.。·-]|$)\s*[：:、.。·-]?\s*(.*)$/u
const RATIO_LANDSCAPE = /横屏|16\s*[:：]\s*9/u
const SECONDS_INLINE =
  /(?:^\s*[【[(（]?\s*|(?:时长|片长|用时)\s*[为约:：]?\s*|(?:[横竖]屏(?:制作)?|16\s*[:：]\s*9|9\s*[:：]\s*16)\s*[,，、·|｜/（(【-]?\s*)(\d{1,3})\s*(?:秒|s\b)/imu
const SCENE_TITLE = /场景\s*[:：]?\s*([^】\n，,。\s]{2,18})/u
const NON_CONTENT_LINE = /^(?:横屏|竖屏|9\s*[:：]\s*16|16\s*[:：]\s*9|时长|场景|人物|\d+\s*秒)/u
const BRACKETED = /【[^】]*】|（[^）]*）|\([^)]*\)/gu
const SPEAKER_PREFIX = /^[^：:]{0,10}[：:]/u
const WHITESPACE_PUNCTUATION = /[\s\p{P}]/gu

export function itemKeyOf(index: number): string {
  return String(index + 1).padStart(2, '0')
}

function splitScriptSections(raw: string): string[] {
  const lines = raw.replace(/\r\n?/gu, '\n').split('\n')
  const sections: string[] = []
  let current: string[] = []
  const flush = (): void => {
    const section = current.join('\n').trim()
    if (section.length > 0) sections.push(section)
    current = []
  }
  for (const line of lines) {
    if (SEPARATOR.test(line)) {
      flush()
      continue
    }
    const header = HEADER.exec(line)
    if (header) {
      flush()
      const rest = header[1]?.trim() ?? ''
      if (rest.length > 0) current = [rest]
      continue
    }
    current.push(line)
  }
  flush()
  return sections
}

function contentLinesOf(section: string): string[] {
  return section
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !NON_CONTENT_LINE.test(line))
}

function spokenCountOf(lines: readonly string[]): number {
  const cleaned = lines
    .map((line) => line.replace(BRACKETED, '').replace(SPEAKER_PREFIX, ''))
    .join('')
    .replace(WHITESPACE_PUNCTUATION, '')
  return Array.from(cleaned).length
}

function ratioOf(head: string): ScriptRatio {
  return RATIO_LANDSCAPE.test(head) ? '16:9' : '9:16'
}

function detectedSeconds(head: string): number | undefined {
  const matched = SECONDS_INLINE.exec(head)
  if (!matched) return undefined
  const parsed = Number.parseInt(matched[1] ?? '', 10)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

function defaultSecondsOf(spoken: number): number {
  return Math.min(30, Math.max(15, Math.ceil(spoken / 5.4 + 0.6)))
}

function titleOf(head: string, lines: readonly string[], section: string, index: number): string {
  const scene = SCENE_TITLE.exec(head)
  if (scene) return scene[1]!
  const first = lines[0] ?? section.trim()
  const sliced = Array.from(first).slice(0, 18).join('')
  return sliced.length > 0 ? sliced : `文案${index + 1}`
}

function warningFor(seconds: number, spoken: number): { secondsValid: boolean; warning: string | null } {
  const secondsValid = Number.isInteger(seconds) && seconds >= 4 && seconds <= 30
  if (!secondsValid) return { secondsValid: false, warning: SECONDS_INVALID_MESSAGE }
  if (spoken > 6.5 * seconds) return { secondsValid: true, warning: DIALOGUE_LONG_MESSAGE }
  return { secondsValid: true, warning: null }
}

function parseSection(section: string, index: number): ScriptRow {
  const head = section.slice(0, 180)
  const lines = contentLinesOf(section)
  const spoken = spokenCountOf(lines)
  const ratio = ratioOf(head)
  const seconds = detectedSeconds(head) ?? defaultSecondsOf(spoken)
  const title = titleOf(head, lines, section, index)
  const checked = warningFor(seconds, spoken)
  return {
    index,
    itemKey: itemKeyOf(index),
    text: section,
    title,
    ratio,
    seconds,
    spoken,
    ...checked,
  }
}

export function parseScriptText(raw: string): ScriptRow[] {
  return splitScriptSections(raw).map(parseSection)
}

export function applyRowSettings(
  rows: readonly ScriptRow[],
  settings: readonly (ScriptRowSetting | undefined)[] | undefined,
): ScriptRow[] {
  return rows.map((row, index) => {
    const setting = settings?.[index]
    if (!setting) return row
    const ratio = setting.ratio ?? row.ratio
    const seconds = setting.seconds ?? row.seconds
    const title =
      setting.title !== undefined && setting.title.trim().length > 0 ? setting.title.trim() : row.title
    return {
      ...row,
      ratio,
      seconds,
      title,
      ...warningFor(seconds, row.spoken),
    }
  })
}

export function scriptsTextOfRows(rows: readonly Pick<ScriptRow, 'text'>[]): string {
  return rows.map((row) => row.text).join('\n\n---\n\n')
}
