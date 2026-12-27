export function loopbackPlatform(raw: string) {
  if (!URL.canParse(raw)) return false
  const url = new URL(raw)
  return (
    !url.username &&
    !url.password &&
    url.hostname === '127.0.0.1' &&
    ['http:', 'https:'].includes(url.protocol)
  )
}

export function hypitBlocker(env = process.env) {
  if (
    env.OPTISENSUS_HYPIT_LICENSE !== 'internal-synthetic' ||
    env.OPTISENSUS_SERVICE_JWT_ENVIRONMENT !== 'test' ||
    env.OPTISENSUS_API_HOST !== '127.0.0.1'
  )
    return 'HYPIT_LICENSE_BLOCKED'
  if (env.OPTISENSUS_HYPIT_PRICE !== 'internal-no-charge') return 'HYPIT_PRICE_UNKNOWN'
  if (!loopbackPlatform(env.TC_PLATFORM_BASE_URL ?? '')) return 'HYPIT_RUNTIME_UNAVAILABLE'
  return null
}
