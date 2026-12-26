import type { InsertionDraft, ManuscriptDraftCue } from './manuscript-types.ts'

export type Caption = Pick<ManuscriptDraftCue, 'text' | 'fromFrame' | 'toFrame'>

const screenshotCue = /这个截图|这张图|看这张|给(?:大家|你们)看|看一下|后台/u
const amountContext =
  /(?:[到倒]手|到账|提现|收益|赚到?|收入|入账|月入|佣金|余额|成交额|销售额|订单数|成交单量|单量|销量|月销|卖[了出])(?:大概|大约|合计|超过|将近|接近|差不多|一共|[有是了近才就:：，,])*$/u
const otherMeasure =
  /^(?:页|章|步|个?方法|条视频|个?镜头|次?播放|个?粉丝|个?人阅读|字|次浏览|个?人看|点赞|个?赞|分钟|秒|本书|个?小时)/u
const physicalObject =
  /^(?:木板|表|内容|区域|屏幕|布|板|儿|猫抓板|狗垫|垫子|玩具|毛巾|地方|石头|蛋糕|肉|饼干)/u

function isAmountUnit(suffix: string): boolean {
  if (suffix.startsWith('块')) return !physicalObject.test(suffix.slice(1))
  return /^(?:元(?!件|格|素)|佣金|笔订单|单(?!位|独|词|品|页|元))/u.test(suffix)
}

function isClaim(cue: Caption): boolean {
  const text = cue.text.replace(/\s+/gu, '').replace(/(?<=\d)[,，](?=\d{3}(?!\d))/gu, '')
  if (/[￥¥]\p{Nd}/u.test(text)) return true
  const quantities = text.matchAll(
    /[0-9一二三四五六七八九零〇两十百千万]+(?:[点.][0-9一二三四五六七八九零〇两十百千万]+)?[多余来几个万千百]*/gu,
  )
  for (const { 0: value, index } of quantities) {
    const suffix = text.slice(index + value.length)
    if (isAmountUnit(suffix)) return true
    if (otherMeasure.test(suffix)) continue
    const prefix = text.slice(0, index)
    if (amountContext.test(prefix) || /[0-9]{4,}多$/u.test(value)) return true
    if (
      /(?:月|一天|每天|每年|一年)(?:大概|将近|超过|[有就才是近:：，,])*$/u.test(prefix) &&
      /[千万][多余]?$/u.test(value)
    ) {
      return true
    }
  }
  return false
}

function suggestedStartFrame(cues: readonly Caption[]): number | undefined {
  const explicit = cues.find((cue) => screenshotCue.test(cue.text))
  return (explicit ?? cues.find(isClaim))?.fromFrame
}

export const DEFAULT_INSERTION_DURATION = 3.24

export function roundHalfEven(value: number): number {
  const lower = Math.floor(value)
  const fraction = value - lower
  if (fraction < 0.5) return lower
  if (fraction > 0.5) return lower + 1
  return lower % 2 === 0 ? lower : lower + 1
}

export function resolveTiming(
  draft: InsertionDraft,
  timeline: { fps: number; frameCount: number },
  cues: readonly Caption[],
): InsertionDraft {
  if (draft.atSeconds.trim()) return draft
  const { fps, frameCount } = timeline
  const fallback = Math.min(roundHalfEven(frameCount * 0.23), roundHalfEven(fps * 6))
  const start = suggestedStartFrame(cues) ?? fallback
  const resolved = { ...draft, atSeconds: String(start / fps) }
  if (draft.durationSeconds.trim()) return resolved
  const end = start + roundHalfEven(DEFAULT_INSERTION_DURATION * fps)
  const crossing = cues.find(
    (cue) => cue.fromFrame < end && end < cue.toFrame && cue.toFrame <= end + fps * 0.8,
  )
  if (crossing) resolved.durationSeconds = String((crossing.toFrame - start) / fps)
  return resolved
}
