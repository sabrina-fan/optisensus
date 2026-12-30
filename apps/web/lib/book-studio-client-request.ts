import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'

export class BookStudioApiError extends Error {
  override readonly name = 'BookStudioApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  init?.signal?.throwIfAborted()
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'BOOK_STUDIO_REQUEST_FAILED'
    throw new BookStudioApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new BookStudioApiError('BOOK_STUDIO_RESPONSE_INVALID', fallback, response.status)
  return payload
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

export function bookPath(base: string, bookId: string, suffix = ''): string {
  return `${base}/${encodeURIComponent(bookId)}${suffix}`
}
