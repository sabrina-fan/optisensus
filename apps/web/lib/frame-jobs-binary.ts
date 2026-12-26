const BINARY_CACHE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const

const SAFE_BINARY_TYPE =
  /^(?:video\/[A-Za-z0-9.+-]+|image\/(?:jpeg|png|webp)|application\/octet-stream)(?:\s*;.*)?$/iu
const SAFE_CONTENT_RANGE = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/u
const SAFE_CONTENT_LENGTH = /^\d{1,12}$/u
const SAFE_DISPOSITION = /^inline(?:; filename="[A-Za-z0-9._-]{1,120}")?$/u

type HeaderRule = {
  readonly source: string
  readonly target: string
  readonly pattern: RegExp
  readonly fixed?: string
}

const BINARY_HEADER_RULES: readonly HeaderRule[] = [
  { source: 'accept-ranges', target: 'Accept-Ranges', pattern: /^bytes$/iu, fixed: 'bytes' },
  { source: 'content-range', target: 'Content-Range', pattern: SAFE_CONTENT_RANGE },
  { source: 'content-length', target: 'Content-Length', pattern: SAFE_CONTENT_LENGTH },
  { source: 'content-disposition', target: 'Content-Disposition', pattern: SAFE_DISPOSITION },
]

function copyBinaryHeader(headers: Headers, upstream: Response, rule: HeaderRule): void {
  const value = upstream.headers.get(rule.source)?.trim()
  if (value === undefined || !rule.pattern.test(value)) return
  headers.set(rule.target, rule.fixed ?? value)
}

export function binaryHeaders(upstream: Response): Headers | undefined {
  const contentType = upstream.headers.get('content-type') ?? ''
  if (!SAFE_BINARY_TYPE.test(contentType)) return undefined
  const headers = new Headers({
    'Content-Type': contentType.split(';', 1)[0]!.trim().toLowerCase(),
    ...BINARY_CACHE_HEADERS,
  })
  for (const rule of BINARY_HEADER_RULES) copyBinaryHeader(headers, upstream, rule)
  return headers
}

export function binaryStatusOk(status: number): boolean {
  return status === 200 || status === 206 || status === 416
}
