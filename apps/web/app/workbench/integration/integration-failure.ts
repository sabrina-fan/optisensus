import type { JsonRecord } from '../../../lib/identity-client.ts'
import { safeErrorMessage } from '../../../lib/identity-client.ts'

type IntegrationFailureKind =
  | 'configuration'
  | 'forbidden'
  | 'not-found'
  | 'timeout'
  | 'service-unavailable'
  | 'invalid-response'
  | 'network'
  | 'rejected'

export type IntegrationFailure = {
  readonly kind: IntegrationFailureKind
  readonly message: string
  readonly status?: number | undefined
  readonly code?: string | undefined
}

export type IntegrationResult<T> =
  | { readonly kind: 'data'; readonly data: T }
  | { readonly kind: 'redirect'; readonly to: '/login' | '/change-password' }
  | { readonly kind: 'error'; readonly error: IntegrationFailure }
  | { readonly kind: 'cancelled' }

const UNAVAILABLE = '业务服务暂不可用，请稍后重试'
const INVALID_RESPONSE = '业务响应异常，请稍后重试'
const REQUEST_TIMEOUT = '请求超时，请稍后重试。'
const NETWORK_FAILURE = '无法连接业务服务，请检查网络后重试。'
const FORBIDDEN = '当前账号无权访问该联调资源。'
const NOT_FOUND = '所请求的联调资源不存在或当前账号无权访问。'
const ORIGIN_FORBIDDEN = '请求来源不受信任，请从工作台重新发起操作。'
const RESPONSE_INVALID_CODE = /(?:^|_)RESPONSE_INVALID$/u
const TIMEOUT_CODE = /(?:^|_)TIMEOUT$/u

export function integrationFailure(
  kind: IntegrationFailureKind,
  message: string,
  details: { readonly status?: number | undefined; readonly code?: string | undefined } = {},
): IntegrationFailure {
  return { kind, message, ...details }
}

function codeOf(payload: JsonRecord | undefined): string | undefined {
  return typeof payload?.code === 'string' ? payload.code : undefined
}

function isTimeoutCode(code: string | undefined): boolean {
  return code === 'TIMEOUT' || (code !== undefined && TIMEOUT_CODE.test(code))
}

function errorResult(
  kind: IntegrationFailureKind,
  status: number,
  payload: JsonRecord | undefined,
  fallback: string,
  code: string | undefined,
): IntegrationResult<never> {
  return {
    kind: 'error',
    error: integrationFailure(kind, safeErrorMessage(payload, fallback), { status, code }),
  }
}

function forbiddenResult(
  status: number,
  payload: JsonRecord | undefined,
  code: string | undefined,
): IntegrationResult<JsonRecord> {
  if (code === 'PASSWORD_CHANGE_REQUIRED') return { kind: 'redirect', to: '/change-password' }
  const kind = code === 'WORKBENCH_ORIGIN_FORBIDDEN' ? 'rejected' : 'forbidden'
  const fallback = kind === 'rejected' ? ORIGIN_FORBIDDEN : FORBIDDEN
  return errorResult(kind, status, payload, fallback, code)
}

function isTimeoutResponse(status: number, code: string | undefined): boolean {
  return status === 408 || status === 504 || isTimeoutCode(code)
}

function isInvalidResponseCode(code: string | undefined): boolean {
  return code !== undefined && RESPONSE_INVALID_CODE.test(code)
}

function isNonSuccess(status: number): boolean {
  return status < 200 || status >= 300
}

function serverFailure(
  status: number,
  payload: JsonRecord | undefined,
  code: string | undefined,
): IntegrationResult<JsonRecord> {
  if (status === 502 && isInvalidResponseCode(code)) {
    return errorResult('invalid-response', status, payload, INVALID_RESPONSE, code)
  }
  return errorResult('service-unavailable', status, payload, UNAVAILABLE, code)
}

export function classifyIntegrationResponse(
  status: number,
  payload: JsonRecord | undefined,
): IntegrationResult<JsonRecord> {
  const code = codeOf(payload)
  if (status === 401) return { kind: 'redirect', to: '/login' }
  if (status === 403) return forbiddenResult(status, payload, code)
  if (status === 404) return errorResult('not-found', status, payload, NOT_FOUND, code)
  if (isTimeoutResponse(status, code)) {
    return errorResult('timeout', status, payload, REQUEST_TIMEOUT, code)
  }
  if (status >= 500) return serverFailure(status, payload, code)
  if (!payload) {
    return errorResult('invalid-response', status, undefined, INVALID_RESPONSE, code)
  }
  if (isNonSuccess(status)) {
    return errorResult('rejected', status, payload, `请求失败（${status}）`, code)
  }
  return { kind: 'data', data: payload }
}

export function classifyTransportFailure(options: {
  readonly cancelled: boolean
  readonly timedOut: boolean
}): IntegrationResult<never> {
  if (options.cancelled) return { kind: 'cancelled' }
  if (options.timedOut) {
    return { kind: 'error', error: integrationFailure('timeout', REQUEST_TIMEOUT) }
  }
  return { kind: 'error', error: integrationFailure('network', NETWORK_FAILURE) }
}

export function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}
