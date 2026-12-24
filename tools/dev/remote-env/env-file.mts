import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { EnvObservation } from './types.mts'

const ALLOWED_KEYS = ['TC_PLATFORM_SERVER_IP', 'TC_PLATFORM_BASE_URL'] as const
const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/u

export type AllowedEnv = {
  TC_PLATFORM_SERVER_IP?: string
  TC_PLATFORM_BASE_URL?: string
}

export type BaseUrlInspection = {
  normalized: string | null
  host: string | null
  problem: string | null
  port: number | null
}

export function isIpv4(value: string): boolean {
  return IPV4.test(value)
}

function stripQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1)
  }
  return value
}

export function parseAllowedEnv(text: string): AllowedEnv {
  const out: AllowedEnv = {}
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#')) continue
    const body = line.startsWith('export ') ? line.slice(7).trim() : line
    const index = body.indexOf('=')
    if (index <= 0) continue
    const key = body.slice(0, index).trim()
    const value = stripQuotes(body.slice(index + 1).trim())
    if (value.length === 0) continue
    if (!(ALLOWED_KEYS as readonly string[]).includes(key)) continue
    if (key === 'TC_PLATFORM_SERVER_IP') out.TC_PLATFORM_SERVER_IP = value
    if (key === 'TC_PLATFORM_BASE_URL') out.TC_PLATFORM_BASE_URL = value
  }
  return out
}

export function inspectBaseUrl(raw: string | undefined): BaseUrlInspection {
  if (raw === undefined || raw.length === 0) {
    return { normalized: null, host: null, problem: 'TC_PLATFORM_BASE_URL 未配置', port: null }
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { normalized: null, host: null, problem: 'TC_PLATFORM_BASE_URL 不是合法 URL', port: null }
  }
  if (url.username.length > 0 || url.password.length > 0) {
    return { normalized: null, host: null, problem: 'TC_PLATFORM_BASE_URL 不得包含凭据', port: null }
  }
  if (url.protocol !== 'https:') {
    return { normalized: null, host: null, problem: '联调入口必须使用 https', port: null }
  }
  if (url.search.length > 0 || url.hash.length > 0) {
    return {
      normalized: null,
      host: null,
      problem: 'TC_PLATFORM_BASE_URL 不得包含查询参数或片段',
      port: null,
    }
  }
  const path = url.pathname.replace(/\/+$/u, '')
  const port = url.port.length > 0 ? Number(url.port) : 443
  return { normalized: `${url.protocol}//${url.host}${path}`, host: url.hostname, problem: null, port }
}

function findEnvFile(repoRoot: string, explicit: string | undefined): string | null {
  if (explicit !== undefined && explicit.trim().length > 0) {
    const resolved = resolve(explicit)
    return existsSync(resolved) ? resolved : null
  }
  const local = resolve(repoRoot, '.env')
  if (existsSync(local)) return local
  try {
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 5000,
    }).trim()
    const commonRoot = dirname(resolve(repoRoot, commonDir))
    const shared = resolve(commonRoot, '.env')
    return existsSync(shared) ? shared : null
  } catch {
    return null
  }
}

export function loadEnvObservation(
  repoRoot: string,
  explicit: string | undefined,
  baseUrlOverride: string | undefined,
): EnvObservation {
  const envFile = findEnvFile(repoRoot, explicit)
  let parsed: AllowedEnv = {}
  if (envFile !== null) {
    try {
      parsed = parseAllowedEnv(readFileSync(envFile, 'utf8'))
    } catch {
      parsed = {}
    }
  }
  const serverIp = parsed.TC_PLATFORM_SERVER_IP ?? null
  const baseRaw = baseUrlOverride ?? parsed.TC_PLATFORM_BASE_URL
  const base = inspectBaseUrl(baseRaw)
  return {
    envFile,
    serverIp,
    serverIpValid: serverIp !== null && isIpv4(serverIp),
    baseUrl: base.normalized,
    baseUrlHost: base.host,
    baseUrlProblem: base.problem,
  }
}
