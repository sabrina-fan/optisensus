export type CreditObservation = {
  creditCount?: number
  creditSource?: 'jimeng.credit_count'
  creditToProviderFeeMicros?: number
}
export function parseCredits(value: Record<string, unknown>) {
  const usage: CreditObservation = {}
  const { creditCount, creditSource, creditToProviderFeeMicros: rate } = value
  if (creditCount !== undefined) {
    if (typeof creditCount !== 'number' || !Number.isFinite(creditCount)) return undefined
    usage.creditCount = creditCount
  }
  if (creditSource !== undefined) {
    if (creditSource !== 'jimeng.credit_count') return undefined
    usage.creditSource = creditSource
  }
  if (rate !== undefined) {
    if (typeof rate !== 'number' || !Number.isSafeInteger(rate) || rate < 1) return undefined
    usage.creditToProviderFeeMicros = rate
  }
  return usage
}
