import { asRecord, readJsonRecord, safeErrorMessage } from './identity-client.ts'

export function fetchStatus() {
  return fetch('/api/status', { cache: 'no-store' })
}

type ProbeSubject = {
  issuer?: string
  audience?: string
  clientId?: string
  tenantId?: string
  ownerNamespace?: string
  scope?: string
}

export type ProbeResult = {
  durationMs: number
  traceId?: string
  service?: string
  subject?: ProbeSubject
  jti?: string
}

const SUBJECT_KEYS = ['issuer', 'audience', 'clientId', 'tenantId', 'ownerNamespace', 'scope'] as const

function pickSubject(subject: Record<string, unknown> | undefined): ProbeSubject | undefined {
  if (!subject) return undefined
  const result: ProbeSubject = {}
  for (const key of SUBJECT_KEYS) {
    const value = subject[key]
    if (typeof value === 'string') result[key] = value
  }
  return result
}

function parseProbe(
  payload: Record<string, unknown> | undefined,
  durationMs: number,
): ProbeResult | undefined {
  const probe = asRecord(payload?.probe)
  if (payload?.status !== 'ok' || probe?.service !== 'platform-api') return undefined
  const subject = pickSubject(asRecord(probe.subject))
  return {
    durationMs,
    service: 'platform-api',
    ...(typeof payload.traceId === 'string' ? { traceId: payload.traceId } : {}),
    ...(typeof probe.jti === 'string' ? { jti: probe.jti } : {}),
    ...(subject ? { subject } : {}),
  }
}

export type ProbeOutcome = { probe: ProbeResult; error?: never } | { probe?: never; error: string }

export async function requestProbe(signal: AbortSignal): Promise<ProbeOutcome> {
  try {
    const start = performance.now()
    const response = await fetch('/api/workbench/admin/platform-probe', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
    })
    const payload = await readJsonRecord(response)
    if (response.status === 401) return { error: '登录已失效，请重新登录后再试。' }
    if (response.status === 403) return { error: '当前会话没有平台管理权限，请刷新页面核对账号。' }
    if (!response.ok) {
      return { error: safeErrorMessage(payload, '服务身份探针失败') }
    }
    const probe = parseProbe(payload, Math.round(performance.now() - start))
    return probe ? { probe } : { error: '服务身份探针响应异常' }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError')
      return { error: '诊断超时，请稍后重试。' }
    return { error: '业务服务暂不可用，请稍后重试' }
  }
}
