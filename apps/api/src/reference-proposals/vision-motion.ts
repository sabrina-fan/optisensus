import { isDeepStrictEqual } from 'node:util'
import { hasExactKeys, isRecord } from '../mp-005-contract-base.js'
import { ReferenceError } from './errors.js'
import type { VisionFrames } from './vision-frames.js'
import { visionSeconds, type VisionInput } from './vision-input.js'
import { visionText } from './vision-text.js'

function invalid(): never {
  throw new ReferenceError('CY_REFERENCE_MODEL_OUTPUT_INVALID', '参考运动证据无效')
}

function detail(value: unknown) {
  if (typeof value !== 'string' || Array.from(value.trim()).length < 3 || Array.from(value).length > 3000)
    invalid()
  return value
}

// 只吸收秒数相减时的浮点舍入误差，保留原始时刻和各边界的开闭规则。
function compareSpan(from: number, to: number, limit: number) {
  const delta = to - from - limit
  const tolerance = Number.EPSILON * (Math.abs(from) + Math.abs(to) + limit)
  return Math.abs(delta) <= tolerance ? 0 : delta
}

function observed(value: unknown, times: number[]) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !times.some((t) => compareSpan(Math.min(t, value), Math.max(t, value), 0.015) < 0)
  )
    invalid()
  return value
}

function report(value: unknown, times: number[]) {
  if (
    new Set(times).size < 6 ||
    !isRecord(value) ||
    !Array.isArray(value.motions) ||
    value.motions.length < 2 ||
    value.motions.length > 24
  )
    invalid()
  const motions = value.motions.map((row: unknown) => {
    if (!isRecord(row)) invalid()
    const from = observed(row.from, times),
      to = observed(row.to, times)
    if (compareSpan(from, to, 0.05) < 0 || compareSpan(from, to, 1.5) > 0) invalid()
    return {
      from,
      to,
      path: detail(row.path),
      easing: detail(row.easing),
      transition: detail(row.transition),
      adaptation: detail(row.adaptation),
    }
  })
  const starts = motions.map((item) => item.from)
  if (compareSpan(Math.min(...starts), Math.max(...starts), 1) < 0) invalid()
  return {
    composition: detail(value.composition),
    typography: detail(value.typography),
    palette: detail(value.palette),
    material: detail(value.material),
    motions,
  }
}

function parseReport(output: Record<string, unknown>, times: number[]) {
  if (output.structured !== undefined) return report(output.structured, times)
  if (typeof output.text !== 'string') invalid()
  let parsed: unknown
  try {
    parsed = JSON.parse(output.text)
  } catch {
    invalid()
  }
  return report(parsed, times)
}

function frameCall(call: unknown, input: VisionInput, aliases: readonly string[]) {
  if (
    !isRecord(call) ||
    call.name !== visionText.tool.name ||
    !isRecord(call.arguments) ||
    !hasExactKeys(call.arguments, ['asset', 'seconds'])
  )
    invalid()
  const { asset, seconds } = call.arguments
  if (typeof asset !== 'string' || !aliases.includes(asset)) invalid()
  if (!Array.isArray(seconds) || seconds.length < 1 || seconds.length > 3) invalid()
  const times = seconds.map((s: unknown) => {
    if (typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > 10800) invalid()
    if (asset === 'reference' && (s < input.reference.startSeconds || s >= input.reference.endSeconds))
      invalid()
    return s
  })
  return { asset, times }
}

type Message = { role: string; content: unknown }
type Batch = { images: Awaited<ReturnType<VisionFrames['extract']>>[number]['image'][]; label: string }

function followup(prompt: string, batches: Batch[]): Message[] {
  // MP-005 限制每请求八图。按完整工具回执保留最近画面，不拆开标签与对应图片。
  const messages: Message[] = [
    { role: 'system', content: visionText.developer },
    { role: 'user', content: prompt },
  ]
  for (const batch of batches) {
    messages.push({ role: 'user', content: [{ type: 'text', text: batch.label }, ...batch.images] })
  }
  return messages
}

export async function studyMotion(
  input: VisionInput,
  frames: VisionFrames,
  aliases: readonly string[],
  submit: (messages: Message[], round: number) => Promise<unknown>,
) {
  const initial = [
    ...(await frames.extract('video', frames.video)),
    ...(await frames.extract('reference', frames.reference)),
  ]
  let messages: Message[] = [
    { role: 'system', content: visionText.developer },
    { role: 'user', content: [{ type: 'text', text: frames.prompt }, ...initial.map((f) => f.image)] },
  ]

  const times: number[] = []
  const batches: Batch[] = []
  let total = 0
  for (let round = 0; ; round++) {
    await frames.recheck()
    attachPrevious(messages, input)
    const output = await submit(messages, round)
    const { calls, record, sources } = readTurn(output, aliases)
    await frames.recheck()
    if (!calls.length) return { analysis: parseReport(record, times), referenceTimes: times }
    const plans = calls.map((call: unknown) => frameCall(call, input, sources))
    const count = plans.reduce((n, plan) => n + plan.times.length, 0)
    total += count
    if (count > 8 || total > 48) invalid()
    await frames.preflight(plans)
    for (const plan of plans) {
      const captured = await frames.extract(plan.asset, plan.times)
      const images = captured.map((f) => f.image)
      const actual = captured.map((f) => f.actual)
      if (images.length !== plan.times.length) invalid()
      const label =
        '当前任务画面 ' + plan.asset + '，依次为 ' + actual.map((t) => visionSeconds(t, 3) + ' 秒').join(', ')
      batches.push({ images, label })
      if (plan.asset === 'reference') times.push(...actual)
    }
    while (batches.reduce((n, b) => n + b.images.length, 0) > 8) batches.shift()
    messages = followup(frames.prompt, batches)
  }
}

function checkFrameText(text: unknown, structured: unknown) {
  if (typeof text !== 'string') invalid()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    invalid()
  }
  if (!isDeepStrictEqual(parsed, structured)) invalid()
}

function readTurn(output: unknown, sources: readonly string[]) {
  if (!isRecord(output)) invalid()
  const calls = output.toolCalls === undefined ? [] : output.toolCalls
  if (!Array.isArray(calls) || calls.length > 8) invalid()
  const value = output.structured
  if (!isRecord(value) || !Object.hasOwn(value, 'frameCalls')) return { calls, record: output, sources }
  if (calls.length) invalid()
  checkFrameText(output.text, value)
  // frameCalls 只承载双片协议。阶段别名仅供原生 toolCalls 使用。
  return { ...frameTurn(value, output), sources: ['video', 'reference'] }
}

function frameTurn(value: Record<string, unknown>, output: Record<string, unknown>) {
  if (!Array.isArray(value.frameCalls) || value.frameCalls.length > 8) invalid()
  if (!value.frameCalls.length) {
    if (!hasExactKeys(value, ['frameCalls', 'report'])) invalid()
    return { calls: [], record: { structured: value.report } }
  }
  if (
    !hasExactKeys(value, ['frameCalls']) ||
    !value.frameCalls.every((item: unknown) => isRecord(item) && hasExactKeys(item, ['name', 'arguments']))
  )
    invalid()
  return { calls: value.frameCalls, record: output }
}

function attachPrevious(messages: Message[], input: VisionInput) {
  if (input.session?.previous) messages.splice(1, 0, { role: 'assistant', content: input.session.previous })
  if (Buffer.byteLength(JSON.stringify(messages)) > 128 * 1024) invalid()
}
