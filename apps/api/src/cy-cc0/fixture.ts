import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { isRecord } from '../imports/util.ts'
import type { CyCc0Fetch, CyCc0FetchResult } from './source.ts'

const MAX_FIXTURE_FILE_BYTES = 8 * 1024 * 1024
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024
const ALLOWED_HEADERS = new Set(['content-type', 'content-length', 'content-encoding', 'location'])

type FixtureResponse = {
  status: number
  headers: Record<string, string>
  bytes: Buffer
}

function validUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      url.origin === 'https://opengameart.org' &&
      !url.username &&
      !url.password &&
      !url.hash &&
      (url.port === '' || url.port === '443')
    )
  } catch {
    return false
  }
}

function decodeBase64(value: unknown): Buffer {
  if (typeof value !== 'string' || value.length > Math.ceil((MAX_RESPONSE_BYTES * 4) / 3) + 4)
    throw new Error('协议替身响应字节无效')
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value))
    throw new Error('协议替身响应不是严格 base64')
  return Buffer.from(value, 'base64')
}

function parseResponse(value: unknown, url: string): FixtureResponse {
  if (!isRecord(value)) throw new Error('协议替身响应必须是对象')
  const keys = Object.keys(value)
  if (keys.some((key) => !['status', 'headers', 'bodyBase64'].includes(key)))
    throw new Error('协议替身响应包含未知字段')
  if (
    typeof value.status !== 'number' ||
    !Number.isSafeInteger(value.status) ||
    value.status < 100 ||
    value.status > 599
  )
    throw new Error('协议替身状态码无效')
  const headers = fixtureHeaders(value.headers)
  if (!validUrl(url)) throw new Error('协议替身只允许 OpenGameArt HTTPS 地址')
  const bytes = decodeBase64(value.bodyBase64)
  if (bytes.byteLength > MAX_RESPONSE_BYTES) throw new Error('协议替身响应超限')
  return { status: value.status, headers, bytes }
}

async function readFixtureResponse(file: string, url: string): Promise<CyCc0FetchResult> {
  const bytes = await readFile(file)
  if (!bytes.length || bytes.byteLength > MAX_FIXTURE_FILE_BYTES) throw new Error('协议替身文件大小无效')
  const parsed = JSON.parse(bytes.toString('utf8')) as unknown
  if (!isRecord(parsed) || parsed.formatVersion !== 1 || !isRecord(parsed.responses))
    throw new Error('协议替身文件格式无效')
  if (Object.keys(parsed).some((key) => !['formatVersion', 'responses'].includes(key)))
    throw new Error('协议替身文件包含未知字段')
  for (const candidate of Object.keys(parsed.responses)) {
    if (!validUrl(candidate)) throw new Error('协议替身包含非 OpenGameArt 地址')
  }
  const response = parsed.responses[url]
  if (response === undefined) return { status: 404, headers: {}, bytes: Buffer.alloc(0) }
  const result = parseResponse(response, url)
  return { status: result.status, headers: result.headers, bytes: result.bytes }
}

export class FixtureCyCc0Source implements CyCc0Fetch {
  constructor(private readonly file: string) {
    if (!isAbsolute(file)) throw new Error('协议替身文件必须是绝对路径')
  }

  get(url: string): Promise<CyCc0FetchResult> {
    return readFixtureResponse(this.file, url)
  }
}

function fixtureHeaders(input: unknown) {
  if (input !== undefined && !isRecord(input)) throw new Error('协议替身响应头无效')
  const headers: Record<string, string> = {}
  for (const [rawName, rawValue] of Object.entries(input ?? {})) {
    const name = rawName.toLowerCase()
    if (!ALLOWED_HEADERS.has(name) || typeof rawValue !== 'string' || rawValue.length > 256)
      throw new Error('协议替身响应头不在允许列表')
    if (/[\r\n]/u.test(rawValue)) throw new Error('协议替身响应头包含控制字符')
    headers[name] = rawValue
  }
  return headers
}
