const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])

export function safeError(code: string): never {
  throw new Error(code)
}

export function normalizeHost(host: string): string {
  const normalized = host.replace(/^\[|\]$/gu, '').toLowerCase()
  return normalized === 'localhost' ? '127.0.0.1' : normalized
}

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.replace(/^\[|\]$/gu, '').toLowerCase())
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255))
    return false
  const [a, b] = parts
  return a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)
}

export function isAllowedServerHost(host: string): boolean {
  const normalized =
    host
      .split('/')[0]
      ?.replace(/^\[|\]$/gu, '')
      .toLowerCase() ?? ''
  return (
    isLoopbackHost(normalized) ||
    isPrivateIpv4(normalized) ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80:')
  )
}
