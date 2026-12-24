import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'

export type JsonRecord = Record<string, unknown>

export const ALLOWED_TARGET = 'local-synthetic'
export const RUN_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,31}$/u

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const SENSITIVE_KEY =
  /(password|passwd|secret|token|private.*key|connection.*url|database.*url|redis.*url|admin.*url|runtime.*url|migration.*url|pem)/iu

export class IntegrationError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'IntegrationError'
    this.code = code
  }
}

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateRunId(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new IntegrationError('RUN_ID_REQUIRED', '缺少 testRunId，拒绝执行')
  }
  if (!RUN_ID_PATTERN.test(raw)) {
    throw new IntegrationError('RUN_ID_INVALID', 'testRunId 须为 3-32 位小写字母、数字或连字符')
  }
  return raw
}

export function validateTarget(raw: unknown): typeof ALLOWED_TARGET {
  const target = (typeof raw === 'string' ? raw : ALLOWED_TARGET).trim().toLowerCase()
  if (target !== ALLOWED_TARGET) {
    throw new IntegrationError(
      'PRODUCTION_TARGET_REJECTED',
      `拒绝目标 ${target || '(空)'}：仅允许 ${ALLOWED_TARGET}，禁止指向生产或远端环境`,
    )
  }
  return ALLOWED_TARGET
}

export function assertLoopbackUrl(raw: unknown, kind: 'postgres' | 'redis'): URL {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new IntegrationError(`${kind.toUpperCase()}_URL_REQUIRED`, `缺少 ${kind} 连接地址`)
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new IntegrationError(`${kind.toUpperCase()}_URL_INVALID`, `${kind} 连接地址不合法`)
  }
  const protocolOk =
    kind === 'postgres'
      ? url.protocol === 'postgres:' || url.protocol === 'postgresql:'
      : url.protocol === 'redis:'
  if (!protocolOk) throw new IntegrationError(`${kind.toUpperCase()}_URL_INVALID`, `${kind} 连接协议不受支持`)
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    throw new IntegrationError(
      'PRODUCTION_URL_REJECTED',
      `拒绝非本机 ${kind} 地址：仅允许环回地址，禁止连接生产或远端数据库`,
    )
  }
  if (kind === 'postgres' && url.pathname.replace(/^\/+/u, '').length === 0) {
    throw new IntegrationError('POSTGRES_URL_INVALID', 'PostgreSQL 连接地址缺少数据库名')
  }
  return url
}

export function resolveWorkspace(raw: unknown, label = 'workspace'): string {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new IntegrationError('WORKSPACE_REQUIRED', `缺少本地工作目录 --${label}`)
  }
  return resolve(raw)
}

export function assertPathInside(base: string, target: string, code: string, message: string): string {
  const root = resolve(base)
  const resolved = resolve(target)
  if (resolved !== root && !resolved.startsWith(`${root}${sep}`)) {
    throw new IntegrationError(code, message)
  }
  return resolved
}

export async function ensureDir(path: string, mode = 0o700): Promise<void> {
  await mkdir(path, { recursive: true, mode })
}

export async function writeJson(path: string, value: unknown, mode = 0o644): Promise<void> {
  await ensureDir(dirname(path), 0o700)
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode })
  await chmod(path, mode)
}

export async function readJsonRecord(path: string, code: string, label: string): Promise<JsonRecord> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch {
    throw new IntegrationError(code, `${label}不存在或不可读取`)
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed)) throw new Error('not-record')
    return parsed
  } catch {
    throw new IntegrationError(code, `${label}格式不合法`)
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

export function redactSecrets(text: string, secrets: readonly string[] = []): string {
  let result = text
    .replace(/(postgres(?:ql)?:\/\/[^:\s/@]+):([^@\s]+)@/giu, '$1:***@')
    .replace(/(redis:\/\/[^:\s/@]*):([^@\s]+)@/giu, '$1:***@')
    .replace(/(Authorization:\s*Bearer\s+)[^\s]+/giu, '$1***')
    .replace(/([?&](?:sig|token|password)=)[^&\s]+/giu, '$1***')
  for (const secret of secrets) {
    if (secret.length >= 4) result = result.replace(new RegExp(escapeRegExp(secret), 'gu'), '***')
  }
  return result
}

function addSensitiveString(value: string, out: Set<string>): void {
  if (value.length < 4) return
  out.add(value)
  try {
    const url = new URL(value)
    if (url.password.length >= 4) out.add(decodeURIComponent(url.password))
  } catch {
    // 非 URL 字符串无需拆分
  }
}

function collectSecrets(value: unknown, out: Set<string>, sensitive = false): void {
  if (typeof value === 'string') {
    if (sensitive) addSensitiveString(value, out)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectSecrets(item, out, sensitive)
    return
  }
  if (!isRecord(value)) return
  for (const [key, item] of Object.entries(value)) {
    collectSecrets(item, out, sensitive || SENSITIVE_KEY.test(key))
  }
}

export function secretValuesOf(...records: readonly unknown[]): string[] {
  const out = new Set<string>()
  for (const record of records) collectSecrets(record, out, false)
  return [...out].sort((left, right) => right.length - left.length)
}

export function assertNoSecrets(text: string, secrets: readonly string[]): void {
  const credentialUrl =
    /(?:postgres(?:ql)?|redis):\/\/[^:\s/@]+:[^@\s]+@|Bearer\s+[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|[?&](?:sig|token|password|signature)=[A-Za-z0-9._~%-]{6,}/u
  if (credentialUrl.test(text)) {
    throw new IntegrationError('EVIDENCE_SECRET_LEAK', '证据包含带凭据的连接串或令牌，拒绝写入')
  }
  for (const secret of secrets) {
    if (secret.length >= 4 && text.includes(secret)) {
      throw new IntegrationError('EVIDENCE_SECRET_LEAK', '证据包含受限凭据或密钥，拒绝写入')
    }
  }
}

export async function readEvidenceForRun(rawPath: unknown, runId: string): Promise<JsonRecord> {
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    throw new IntegrationError('EVIDENCE_REQUIRED', '清理前必须提供本次运行的证据文件 --evidence')
  }
  let payload: unknown
  try {
    payload = JSON.parse(await readFile(resolve(rawPath), 'utf8')) as unknown
  } catch {
    throw new IntegrationError('EVIDENCE_MISSING', '清理前必须保存可读取的本次运行证据')
  }
  if (!isRecord(payload) || payload.testRunId !== runId) {
    throw new IntegrationError('EVIDENCE_MISMATCH', '证据中的 testRunId 与本次清理目标不一致，拒绝清理')
  }
  return payload
}

export function assertLoopbackHttpUrl(raw: unknown, label = '服务'): URL {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new IntegrationError('HTTP_URL_REQUIRED', `缺少 ${label} 地址`)
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new IntegrationError('HTTP_URL_INVALID', `${label}地址不合法`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new IntegrationError('HTTP_URL_INVALID', `${label}地址协议不受支持`)
  }
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    throw new IntegrationError(
      'PRODUCTION_URL_REJECTED',
      `拒绝非本机 ${label} 地址：仅允许环回地址，禁止访问远端或生产服务`,
    )
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new IntegrationError('HTTP_URL_INVALID', `${label}地址不得包含凭据`)
  }
  return url
}
