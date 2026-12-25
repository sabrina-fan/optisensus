export type EvaluationExportConfig =
  | { readonly enabled: false }
  | {
      readonly enabled: true
      readonly baseUrl: string
      readonly publicKey: string
      readonly secretKey: string
      readonly timeoutMs: number
    }

const ENABLED_KEY = 'OPTISENSUS_AGENT_EVALUATION_EXPORT_ENABLED'
const BASE_URL_KEY = 'OPTISENSUS_AGENT_EVALUATION_LANGFUSE_BASE_URL'
const PUBLIC_KEY_KEY = 'OPTISENSUS_AGENT_EVALUATION_LANGFUSE_PUBLIC_KEY'
const SECRET_KEY_KEY = 'OPTISENSUS_AGENT_EVALUATION_LANGFUSE_SECRET_KEY'
const TIMEOUT_KEY = 'OPTISENSUS_AGENT_EVALUATION_LANGFUSE_TIMEOUT_MS'
const DEFAULT_TIMEOUT_MS = 2000

function parseBaseUrl(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim().length === 0) return undefined
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    if (url.username || url.password || url.search || url.hash) return undefined
    return url.toString().replace(/\/+$/u, '')
  } catch {
    return undefined
  }
}

function parseTimeout(raw: string | undefined): number | undefined {
  if (raw === undefined) return DEFAULT_TIMEOUT_MS
  if (!/^\d+$/u.test(raw.trim())) return undefined
  const value = Number(raw.trim())
  return Number.isSafeInteger(value) && value >= 100 && value <= 60000 ? value : undefined
}

function nonEmpty(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  const value = raw.trim()
  return value.length > 0 ? value : undefined
}

export function resolveEvaluationExportConfig(
  env: Readonly<Record<string, string | undefined>>,
): EvaluationExportConfig {
  if (env[ENABLED_KEY] !== 'true') return { enabled: false }
  const baseUrl = parseBaseUrl(env[BASE_URL_KEY])
  const publicKey = nonEmpty(env[PUBLIC_KEY_KEY])
  const secretKey = nonEmpty(env[SECRET_KEY_KEY])
  const timeoutMs = parseTimeout(env[TIMEOUT_KEY])
  if (
    baseUrl === undefined ||
    publicKey === undefined ||
    secretKey === undefined ||
    timeoutMs === undefined
  ) {
    return { enabled: false }
  }
  return { enabled: true, baseUrl, publicKey, secretKey, timeoutMs }
}
