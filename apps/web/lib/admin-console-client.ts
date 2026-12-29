import { readJsonRecord, safeErrorMessage } from './identity-client.ts'
import {
  parseAdminExtensionsPayload,
  parseAdminLogsPayload,
  parseAdminSettingsPayload,
  parseAdminUsersPayload,
  type AdminExtensionView,
  type AdminLogRow,
  type AdminSettingsPayload,
  type AdminUsersPayload,
} from './admin-console-model.ts'
import { parseAdminUsagePage, type AdminUsagePage } from './admin-usage-page.ts'

class AdminConsoleError extends Error {
  override readonly name = 'AdminConsoleError'
  readonly code: string
  readonly status: number

  constructor(message: string, code: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

type Parser<T> = (payload: unknown) => T | undefined

function adminBase(workspaceId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/admin`
}

function workbenchBase(workspaceId: string, workbench: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}`
}

type RequestOptions = { headers?: Record<string, string>; signal?: AbortSignal | undefined }
function requestInit(method: 'GET' | 'PUT', body: unknown, options?: RequestOptions): RequestInit {
  const timeout = AbortSignal.timeout(15_000)
  const headers: Record<string, string> = { Accept: 'application/json', ...options?.headers }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  }
}

async function request<T>(
  path: string,
  method: 'GET' | 'PUT',
  body: unknown,
  parse: Parser<T>,
  invalidMessage: string,
  options?: RequestOptions,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, requestInit(method, body, options))
  } catch {
    throw new AdminConsoleError('业务服务暂不可用，请稍后重试', 'ADMIN_CONSOLE_UNAVAILABLE', 0)
  }
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'ADMIN_CONSOLE_REQUEST_FAILED'
    throw new AdminConsoleError(
      safeErrorMessage(payload, '管理后台请求失败，请稍后重试'),
      code,
      response.status,
    )
  }
  const parsed = parse(payload)
  if (parsed === undefined) {
    throw new AdminConsoleError(invalidMessage, 'ADMIN_CONSOLE_RESPONSE_INVALID', response.status)
  }
  return parsed
}

export function fetchAdminUsers(workspaceId: string): Promise<AdminUsersPayload> {
  return request(
    `${adminBase(workspaceId)}/users`,
    'GET',
    undefined,
    parseAdminUsersPayload,
    '用户列表响应异常',
  )
}

export function fetchAdminSettings(workspaceId: string): Promise<AdminSettingsPayload> {
  return request(
    `${adminBase(workspaceId)}/settings`,
    'GET',
    undefined,
    parseAdminSettingsPayload,
    '工作空间设置响应异常',
  )
}

export function updateAdminSettings(workspaceId: string, name: string): Promise<AdminSettingsPayload> {
  return request(
    `${adminBase(workspaceId)}/settings`,
    'PUT',
    { name },
    parseAdminSettingsPayload,
    '更新工作空间设置响应异常',
  )
}

export function fetchAdminExtensions(workspaceId: string, workbench: string): Promise<AdminExtensionView[]> {
  return request(
    `${workbenchBase(workspaceId, workbench)}/extensions`,
    'GET',
    undefined,
    parseAdminExtensionsPayload,
    '扩展列表响应异常',
  )
}

export function fetchAdminLogs(workspaceId: string, workbench: string, limit = 50): Promise<AdminLogRow[]> {
  return request(
    `${workbenchBase(workspaceId, workbench)}/observability/records?limit=${limit}`,
    'GET',
    undefined,
    parseAdminLogsPayload,
    '运行日志响应异常',
  )
}

export function fetchAdminUsageSummary(
  workspaceId: string,
  workbench: string,
  previous?: AdminUsagePage,
  signal?: AbortSignal,
) {
  const cursor = previous?.nextCursor
  const suffix = cursor ? '?pageSize=20&cursor=' + encodeURIComponent(cursor) : ''
  return request(
    workbenchBase(workspaceId, workbench) + '/usage/summary' + suffix,
    'GET',
    undefined,
    (payload) => parseAdminUsagePage(payload, previous),
    '用量汇总响应异常，请刷新管理页。',
    { headers: { 'X-Admin-Usage-Page': '20' }, signal },
  )
}
export function adminAccessDenied(error: unknown) {
  return error instanceof AdminConsoleError && [401, 403, 404].includes(error.status)
}
