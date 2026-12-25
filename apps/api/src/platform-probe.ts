import { platformRequestTimeoutMs, type PlatformConfig } from './platform-readiness.js'

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function probeSubjectView(
  subject: Record<string, unknown> | undefined,
): Record<string, string | undefined> | undefined {
  if (!subject) return undefined
  const view: Record<string, string | undefined> = {
    issuer: stringValue(subject.issuer),
    audience: stringValue(subject.audience),
    clientId: stringValue(subject.clientId),
    tenantId: stringValue(subject.tenantId),
    ownerNamespace: stringValue(subject.ownerNamespace),
    scope: stringValue(subject.scope),
  }
  const environment = stringValue(subject.environment)
  if (environment !== undefined) view.environment = environment
  const actorId = stringValue(subject.actorId)
  if (actorId !== undefined) view.actorId = actorId
  return view
}

export async function readProbePayload(response: Response): Promise<Record<string, unknown> | undefined> {
  try {
    return record(await response.json())
  } catch {
    return undefined
  }
}

export async function fetchPlatformProbe(
  platform: PlatformConfig,
  token: string,
  traceId: string,
): Promise<Response | undefined> {
  try {
    return await fetch(`${platform.baseUrl}/v1/identity/probe`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Trace-Id': traceId,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(platformRequestTimeoutMs(platform)),
    })
  } catch {
    return undefined
  }
}

export function probeResponseValid(
  response: Response,
  body: Record<string, unknown> | undefined,
): body is Record<string, unknown> {
  return Boolean(body && response.status === 200 && body.status === 'ok' && body.service === 'platform-api')
}

export function probeResultBody(traceId: string, body: Record<string, unknown>): unknown {
  const subject = probeSubjectView(record(body.subject))
  return {
    status: 'ok',
    traceId,
    probe: {
      service: 'platform-api',
      ...(subject ? { subject } : {}),
      ...(stringValue(body.jti) ? { jti: stringValue(body.jti) } : {}),
    },
  }
}
