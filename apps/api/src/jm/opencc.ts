import { Converter } from 'opencc-js'

const toSimplified = Converter({ from: 't', to: 'cn' })
const toSimplifiedTw = Converter({ from: 'tw', to: 'cn' })
const toSimplifiedHk = Converter({ from: 'hk', to: 'cn' })

const VARIANT_MAP: Readonly<Record<string, string>> = {
  妳: '你',
  後: '后',
  壹: '一',
  贰: '二',
  叁: '三',
  肆: '四',
  伍: '五',
  陆: '六',
  柒: '七',
  捌: '八',
  玖: '九',
  拾: '十',
  佰: '百',
  仟: '千',
}

export function simplifiedOpenCc(text: string): string {
  if (text.length === 0) return text
  return toSimplified(toSimplifiedHk(toSimplifiedTw(text)))
}

export function normalizeReviewText(text: string): string {
  const normalized = simplifiedOpenCc(text.normalize('NFKC')).toLowerCase()
  let mapped = ''
  for (const character of normalized) {
    mapped += VARIANT_MAP[character] ?? character
  }
  return mapped.replace(/[^\u4e00-\u9fffa-z0-9]/gu, '')
}
