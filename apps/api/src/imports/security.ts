import { addAccountEntry, addLocalPath, createImportContext, type ImportContext } from './context.ts'
import { extensionOf, isRecord, locationOf, safeAssign, tryDecodeUtf8 } from './util.ts'

const CREDENTIAL_KEYS = new Set([
  'password',
  'passwd',
  'pwd',
  'secret',
  'clientsecret',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'authtoken',
  'authorization',
  'cookie',
  'apikey',
  'privatekey',
  'credential',
  'credentials',
  'sessionkey',
  'accesskey',
  'secretkey',
  'tokenstore',
])

const ACCOUNT_KEYS = new Set([
  'codexthreadid',
  'codexserviceid',
  'jimengaccount',
  'account',
  'accountid',
  'accountemail',
  'user',
  'userid',
  'username',
  'tenantid',
  'ownernamespace',
  'workspaceid',
  'sessionid',
  'threadid',
  'serviceid',
  'login',
  'authuser',
  'deviceid',
  'memberid',
])

const PATH_PATTERN_SOURCE =
  '(?:^|[\\s"\'=:(,\\[])((?:\\/(?:Users|home|private|var|tmp|Volumes|root|mnt|opt|Applications|etc)\\/[^\\s"\'<>|,;)\\]}]+)|(?:[A-Za-z]:[\\\\/][^\\s"\'<>|,;)\\]}]+)|(?:\\\\\\\\[A-Za-z0-9._-]+\\\\[A-Za-z0-9._$-]+[^\\s"\'<>|,;)\\]}]*))'

const TEXT_EXTENSIONS = new Set([
  'txt',
  'log',
  'md',
  'markdown',
  'csv',
  'srt',
  'vtt',
  'tsx',
  'ts',
  'jsx',
  'js',
  'mjs',
  'cjs',
  'css',
  'html',
  'htm',
  'xml',
  'yaml',
  'yml',
  'ini',
  'toml',
  'sh',
  'py',
  'json',
  'jsonc',
])

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_\-\s]/gu, '')
}

function classifyKey(key: string): 'credential' | 'account' | null {
  const normalized = normalizeKey(key)
  if (
    CREDENTIAL_KEYS.has(normalized) ||
    normalized.endsWith('apikey') ||
    normalized.endsWith('secret') ||
    normalized.endsWith('password') ||
    normalized.endsWith('token')
  ) {
    return 'credential'
  }
  if (
    ACCOUNT_KEYS.has(normalized) ||
    normalized.endsWith('account') ||
    normalized.endsWith('accountid') ||
    normalized.endsWith('accountemail')
  ) {
    return 'account'
  }
  return null
}

function sanitizeArray(value: unknown[], ctx: ImportContext, manifest: string, suffix: string): unknown[] {
  return value.map((item, index) =>
    sanitizeValue(item, ctx, manifest, suffix ? `${suffix}[${index}]` : `[${index}]`),
  )
}

function sanitizeField(
  key: string,
  value: unknown,
  ctx: ImportContext,
  manifest: string,
  suffix: string,
): { keep: boolean; value?: unknown } {
  const childSuffix = suffix ? `${suffix}.${key}` : key
  const kind = classifyKey(key)
  if (kind === null) return { keep: true, value: sanitizeValue(value, ctx, manifest, childSuffix) }
  const included = kind === 'account' && ctx.includeAccountData
  addAccountEntry(ctx, {
    location: locationOf(manifest, childSuffix),
    key,
    kind,
    action: included ? 'included' : 'removed',
  })
  if (!included) return { keep: false }
  return { keep: true, value: sanitizeValue(value, ctx, manifest, childSuffix) }
}

export function sanitizeValue(value: unknown, ctx: ImportContext, manifest: string, suffix = ''): unknown {
  if (Array.isArray(value)) return sanitizeArray(value, ctx, manifest, suffix)
  if (!isRecord(value)) return value
  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    const sanitized = sanitizeField(key, entry, ctx, manifest, suffix)
    if (sanitized.keep) safeAssign(result, key, sanitized.value)
  }
  return result
}

export function sanitizedForDigest(value: unknown): unknown {
  return sanitizeValue(value, createImportContext(new Map(), false), '', '')
}

function cleanPath(value: string): string {
  return value.replace(/[.,;:!?，。；：！？、]+$/u, '')
}

function scanString(value: string, ctx: ImportContext, location: string): void {
  const pattern = new RegExp(PATH_PATTERN_SOURCE, 'gu')
  for (const match of value.matchAll(pattern)) {
    const candidate = match[1]
    if (candidate !== undefined) addLocalPath(ctx, location, cleanPath(candidate))
  }
}

function walkLocalPaths(
  value: unknown,
  ctx: ImportContext,
  manifest: string,
  suffix: string,
  depth: number,
): void {
  if (depth > 64) return
  if (typeof value === 'string') {
    scanString(value, ctx, locationOf(manifest, suffix))
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      walkLocalPaths(item, ctx, manifest, suffix ? `${suffix}[${index}]` : `[${index}]`, depth + 1),
    )
    return
  }
  if (!isRecord(value)) return
  for (const [key, entry] of Object.entries(value)) {
    const childSuffix = suffix ? `${suffix}.${key}` : key
    walkLocalPaths(entry, ctx, manifest, childSuffix, depth + 1)
  }
}

export function scanStructuredLocalPaths(value: unknown, ctx: ImportContext, manifest: string): void {
  walkLocalPaths(value, ctx, manifest, '', 0)
}

export function scanTextMembers(
  ctx: ImportContext,
  members: Map<string, Buffer>,
  excluded: Set<string>,
): void {
  for (const [path, data] of members) {
    if (excluded.has(path) || !TEXT_EXTENSIONS.has(extensionOf(path))) continue
    const text = tryDecodeUtf8(data)
    if (text === undefined) continue
    const lines = text.split(/\r?\n/u)
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? ''
      scanString(line, ctx, `${path}:${index + 1}`)
    }
  }
}
