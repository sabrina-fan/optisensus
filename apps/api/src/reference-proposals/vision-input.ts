import { hasExactKeys, isRecord, matchesPattern, MP005_PATTERNS } from '../mp-005-contract-base.js'
import { ReferenceError } from './errors.js'
import { visionText } from './vision-text.js'

function invalid(): never {
  throw new ReferenceError('CY_REFERENCE_INVALID_INPUT', '参考片图文分析参数无效')
}

function key(value: unknown) {
  if (!matchesPattern(value, MP005_PATTERNS.profileKey)) invalid()
  return value
}

function text(value: unknown) {
  if (typeof value !== 'string' || /[\uD800-\uDFFF]/u.test(value)) invalid()
  return value
}

function integer(value: unknown, min = 1) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) invalid()
  return value
}

function projectInput(raw: unknown, rechoose: boolean) {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, [
      'taskId',
      'version',
      'frames',
      'fps',
      'width',
      'height',
      'script',
      'captions',
      'seen',
      'options',
    ])
  )
    invalid()
  const { captions, seen, options } = raw
  if (!Array.isArray(captions) || !Array.isArray(seen) || !Array.isArray(options)) invalid()
  validateStage(rechoose, options, seen)
  const frames = integer(raw.frames)
  const lines = captions.map((item: unknown, index) => {
    if (!isRecord(item) || !hasExactKeys(item, ['from', 'to', 'text'])) invalid()
    const from = integer(item.from, 0),
      to = integer(item.to)
    if (from >= to || to > frames) invalid()
    return `${index} | ${from}–${to} | ${text(item.text)}`
  })
  const taskId = key(raw.taskId)
  if (!/^[a-zA-Z0-9_-]+$/u.test(taskId)) invalid()
  return {
    taskId,
    version: key(raw.version),
    frames,
    fps: typeof raw.fps === 'number' && Number.isFinite(raw.fps) && raw.fps > 0 ? raw.fps : invalid(),
    width: integer(raw.width),
    height: integer(raw.height),
    script: Array.from(text(raw.script)).slice(0, 9000).join(''),
    captions: '台词索引\n' + Array.from(lines.join('\n')).slice(0, 18000).join(''),
    seen: seen.map(text),
    options: options.map((item: unknown, i) => {
      if (!isRecord(item) || !hasExactKeys(item, ['slot', 'file']) || item.slot !== 'ABC'[i]) invalid()
      return { slot: item.slot, file: key(item.file) }
    }),
  }
}

export function visionInput(raw: unknown) {
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ['profileKey', 'idempotencyKey', 'video', 'reference', 'command', 'project'])
  )
    invalid()
  const { video, reference, command } = raw
  if (!isRecord(video) || !hasExactKeys(video, ['assetId', 'versionId'])) invalid()
  if (
    !isRecord(reference) ||
    !hasExactKeys(reference, ['assetId', 'versionId', 'startSeconds', 'endSeconds'])
  )
    invalid()
  if (command !== 'start' && command !== 'rechoose') invalid()
  const { startSeconds, endSeconds } = interval(reference)
  return {
    video: { assetId: key(video.assetId), versionId: key(video.versionId) },
    reference: {
      assetId: key(reference.assetId),
      versionId: key(reference.versionId),
      startSeconds,
      endSeconds,
    },
    command: command as 'start' | 'rechoose',
    project: projectInput(raw.project, command === 'rechoose'),
    profileKey: key(raw.profileKey),
    idempotencyKey: key(raw.idempotencyKey),
  }
}
export type VisionInput = ReturnType<typeof visionInput> & {
  session?: { configVersion: number; previous?: string; parentStage?: string }
}

function stateText(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stateText).join(', ') + ']'
  if (isRecord(value))
    return (
      '{' +
      Object.entries(value)
        .map(([k, v]) => JSON.stringify(k) + ': ' + stateText(v))
        .join(', ') +
      '}'
    )
  return JSON.stringify(value)
}

// 原版固定小数在正中点取偶数。二进制浮点仅在奇数 / 2^(位数+1) 时能精确落在十进制中点。
export function visionSeconds(t: number, digits: 2 | 3) {
  const numerator = t * 2 ** (digits + 1)
  if (numerator % 4 === 1) return (Math.floor(t * 10 ** digits) / 10 ** digits).toFixed(digits)
  return t.toFixed(digits)
}

function secondsLiteral(t: number) {
  if (Number.isInteger(t)) return t.toFixed(1)
  if (t < 0.0001) return t.toExponential().replace(/e-(\d)$/u, 'e-0$1')
  return String(t)
}

function labels(seconds: number[]) {
  return seconds.map((t) => visionSeconds(t, 2) + '秒').join(', ')
}

export function visionPrompt(input: VisionInput, video: number[], reference: number[]) {
  const { command, project } = input
  const { version, seen, options } = project
  const state =
    command === 'start' ? { version, phase: 'start', seen } : { version, phase: 'layout', seen, options }
  const values: Record<string, unknown> = {
    ...project,
    command,
    state: stateText(state),
    start: input.reference.startSeconds,
    end: input.reference.endSeconds,
    images: '原片：' + labels(video) + '；参考片：' + labels(reference),
    times: '[' + reference.map(secondsLiteral).join(', ') + ']',
  }
  const user = visionText[command] + visionText.turn.replace(/«(\w+)»/gu, (_, k: string) => String(values[k]))
  if (Buffer.byteLength(JSON.stringify([visionText.developer, user])) > 128 * 1024) invalid()
  return user
}

function interval(reference: Record<string, unknown>) {
  const { startSeconds, endSeconds } = reference
  if (
    typeof startSeconds !== 'number' ||
    typeof endSeconds !== 'number' ||
    !(startSeconds >= 0 && startSeconds < endSeconds && endSeconds <= 1800)
  )
    invalid()
  return { startSeconds, endSeconds }
}

function validateStage(rechoose: boolean, options: unknown[], seen: unknown[]) {
  if (options.length !== (rechoose ? 3 : 0) || (!rechoose && seen.length)) invalid()
}
