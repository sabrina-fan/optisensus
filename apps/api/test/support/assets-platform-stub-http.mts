import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

export function normalizeContentType(value: string): string {
  return value.split(';', 1)[0]!.trim().toLowerCase()
}

export function decodePart(part: string | undefined): Record<string, unknown> {
  if (part === undefined) return {}
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  })
  response.end(payload)
}

export function sendError(response: ServerResponse, status: number, code: string, message: string): void {
  sendJson(response, status, { code, message, retryable: status >= 500 })
}

export async function readBody(request: IncomingMessage, limit: number): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    size += buffer.length
    if (size > limit) return null
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

export async function readJson(request: IncomingMessage): Promise<Record<string, unknown> | null> {
  const body = await readBody(request, 64 * 1024)
  if (body === null) return null
  if (body.length === 0) return {}
  try {
    const value: unknown = JSON.parse(body.toString('utf8'))
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export function baseUrlOf(request: IncomingMessage): string {
  const host = request.headers.host
  return `http://${typeof host === 'string' && host.length > 0 ? host : '127.0.0.1'}`
}

export function iso(ms: number): string {
  return new Date(ms).toISOString()
}

export function hasMagic(contentType: string, data: Buffer): boolean {
  if (normalizeContentType(contentType) === 'image/png') {
    return (
      data.length >= 8 &&
      data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    )
  }
  return true
}
