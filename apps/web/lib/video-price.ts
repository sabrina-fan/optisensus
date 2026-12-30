import { asRecord } from './identity-client.ts'

export type VideoWorkbench = 'ic' | 'cy'
type Price = { source: 'admin' | 'provider' | 'unknown'; estimate: number | null; priceVersion: string }
export type VideoQuote = Price & { confirmation: string; available: number | null; cancellable?: false }
export type VideoFee = Price & {
  overBudget?: boolean
  gross: number | null
  refunded: number
  net: number | null
  review: string | null
}
function amount(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}
function invalid(): never {
  throw new Error('视频费用响应不完整，请重新核价')
}
function priceOf(r: Record<string, unknown>): Price {
  const { source, estimate, priceVersion } = r
  if (typeof priceVersion !== 'string' || !priceVersion.trim()) invalid()
  if (source === 'unknown' && estimate === null) return { source, estimate, priceVersion }
  if ((source === 'admin' || source === 'provider') && amount(estimate))
    return { source, estimate, priceVersion }
  return invalid()
}
export function parseVideoQuote(input: unknown): VideoQuote {
  const r = asRecord(input)
  if (
    !r ||
    typeof r.confirmation !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(r.confirmation) ||
    (r.available !== null && (typeof r.available !== 'number' || !Number.isSafeInteger(r.available)))
  )
    invalid()
  return {
    ...priceOf(r),
    ...(r.cancellable === false ? { cancellable: false as const } : {}),
    confirmation: r.confirmation,
    available: r.available,
  }
}
function isReview(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}
export function parseVideoFee(input: unknown): VideoFee {
  const r = asRecord(input)
  if (!r) invalid()
  const { gross, refunded, net, review } = r
  if (!amount(refunded) || !isReview(review)) invalid()
  if (gross === null && net === null && refunded === 0) return { ...priceOf(r), gross, refunded, net, review }
  if (!amount(gross) || !amount(net) || gross - refunded !== net) invalid()
  return { ...priceOf(r), gross, refunded, net, review, overBudget: r.overBudget === true }
}
function yuan(micros: number) {
  const digits = String(micros).padStart(7, '0')
  return '¥' + digits.slice(0, -6) + '.' + digits.slice(-6, -4) + digits.slice(-4).replace(/0+$/u, '')
}
export function videoQuoteText(price: Price) {
  return price.estimate === null
    ? '费用未知，实扣可能超出预算'
    : (price.source === 'admin' ? '管理员估价 ' : '渠道报价 ') + yuan(price.estimate)
}
export function videoFeeText(fee: VideoFee) {
  if (fee.gross === null || fee.net === null) return videoQuoteText(fee) + ' · 实扣待核'
  return [
    fee.estimate === null ? '提交时无报价' : videoQuoteText(fee),
    '实扣 ' + yuan(fee.gross),
    '累计退款 ' + yuan(fee.refunded),
    '净额 ' + yuan(fee.net),
    ...(fee.overBudget ? ['已超预算'] : []),
    ...(fee.review ? ['待核'] : []),
  ].join(' · ')
}

function videoConfirmationHint(quote: VideoQuote) {
  return (
    (quote.available !== null && quote.available > 0 ? '当前可用 ' + yuan(quote.available) + '。' : '') +
    (quote.estimate === null ? '费用待核，本次不预留人民币额度。' : '') +
    (quote.cancellable === false
      ? '本机即梦不支持撤销，提交后不可取消。最终按实际账单结算。'
      : '最终按实际账单结算，取消也可能产生费用。')
  )
}

// 所有生成入口都必须在持久化提交状态前取得显式确认。令牌只保留在本次调用中。
export async function confirmVideo(
  quote: VideoQuote,
  profile: string,
  resolution?: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-label', '确认视频费用')
  dialog.dataset.testid = 'video-cost-confirm'
  dialog.style.cssText =
    'color:var(--os-color-text);background:var(--os-color-surface-raised);border:1px solid var(--os-color-border);border-radius:16px;max-width:min(420px,90vw);padding:24px'
  const title = document.createElement('strong')
  title.textContent = '确认视频费用'
  const model = document.createElement('p')
  model.textContent = [profile, resolution].filter(Boolean).join(' · ')
  const price = document.createElement('strong')
  price.textContent = videoQuoteText(quote)
  const hint = document.createElement('p')
  hint.textContent = videoConfirmationHint(quote)
  const cancel = document.createElement('button'),
    submit = document.createElement('button')
  cancel.className = 'os-button os-button--ghost'
  cancel.textContent = '暂不生成'
  submit.className = 'os-button os-button--primary'
  submit.style.marginInlineStart = '12px'
  submit.textContent = quote.estimate === null ? '知悉风险，继续生成' : '确认生成'
  dialog.append(title, model, price, hint, cancel, submit)
  document.body.append(dialog)
  const close = () => dialog.close()
  cancel.onclick = close
  submit.onclick = () => dialog.close('confirmed')
  signal?.addEventListener('abort', close, { once: true })
  try {
    await new Promise<void>((resolve) => {
      dialog.onclose = () => resolve()
      dialog.showModal()
    })
    // close 事件异步派发，确认后到交付令牌前仍可能撤权。
    signal?.throwIfAborted()
    if (dialog.returnValue !== 'confirmed') throw new Error('已取消本次提交，未发起生成')
    return quote.confirmation
  } finally {
    signal?.removeEventListener('abort', close)
    dialog.remove()
  }
}
