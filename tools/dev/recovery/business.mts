import { IntegrationError, isRecord, type JsonRecord } from '../integration/safety.mts'
import {
  businessRequest,
  expectStatus,
  projectBase,
  usageBase,
  type BusinessResponse,
  type BusinessScope,
  type BusinessSession,
} from './business-http.mts'

export * from './business-http.mts'
export * from './business-upload.mts'

export async function createProject(
  session: BusinessSession,
  input: { readonly workspaceId: string; readonly workbench: string; readonly name: string },
): Promise<{ id: string; name: string; version: number }> {
  const response = await businessRequest(
    session.baseUrl,
    `/v1/workbench/workspaces/${encodeURIComponent(input.workspaceId)}/workbenches/${encodeURIComponent(input.workbench)}/projects`,
    { method: 'POST', cookie: session.cookie, body: { name: input.name } },
  )
  expectStatus(response, [201], '创建项目')
  const project =
    isRecord(response.json) && isRecord(response.json.project) ? response.json.project : undefined
  if (project === undefined || typeof project.id !== 'string') {
    throw new IntegrationError('BUSINESS_RESPONSE_INVALID', '创建项目响应缺少项目标识')
  }
  return { id: project.id, name: String(project.name), version: Number(project.version) }
}

export async function setBudget(
  scope: BusinessScope,
  body: { userId: string; model: string; unit: string; limitAmount: number },
): Promise<JsonRecord> {
  const response = await businessRequest(scope.baseUrl, `${usageBase(scope)}/budgets`, {
    method: 'PUT',
    cookie: scope.cookie,
    body,
  })
  return expectStatus(response, [200], '设置预算账户')
}

export async function createPricingRule(
  scope: BusinessScope,
  body: {
    taskKind: string
    model: string
    operation: string
    terms: readonly {
      unit: string
      estimateAmount: number
      multiplierNumerator: number
      multiplierDenominator: number
    }[]
  },
): Promise<JsonRecord> {
  const response = await businessRequest(scope.baseUrl, `${usageBase(scope)}/pricing-rules`, {
    method: 'POST',
    cookie: scope.cookie,
    body,
  })
  return expectStatus(response, [201], '创建设价规则')
}

export async function usageSummary(scope: BusinessScope, query: string): Promise<JsonRecord> {
  const response = await businessRequest(scope.baseUrl, `${usageBase(scope)}/summary${query}`, {
    cookie: scope.cookie,
  })
  return expectStatus(response, [200], '读取用量汇总')
}

export async function getAsset(scope: BusinessScope, assetId: string): Promise<JsonRecord> {
  const response = await businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/assets/${encodeURIComponent(assetId)}`,
    { cookie: scope.cookie },
  )
  return expectStatus(response, [200], '读取素材详情')
}

export async function listAssets(scope: BusinessScope): Promise<JsonRecord> {
  const response = await businessRequest(scope.baseUrl, `${projectBase(scope)}/assets`, {
    cookie: scope.cookie,
  })
  return expectStatus(response, [200], '列出素材')
}

export async function createDraft(
  scope: BusinessScope,
  body: { title: string; text: string; references: readonly { assetId: string }[] },
): Promise<BusinessResponse> {
  return businessRequest(scope.baseUrl, `${projectBase(scope)}/drafts`, {
    method: 'POST',
    cookie: scope.cookie,
    body,
  })
}

export async function getDraft(scope: BusinessScope, draftId: string): Promise<JsonRecord> {
  const response = await businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/drafts/${encodeURIComponent(draftId)}`,
    { cookie: scope.cookie },
  )
  return expectStatus(response, [200], '读取草稿')
}

export async function draftAction(
  scope: BusinessScope,
  draftId: string,
  action: 'publish' | 'reconcile' | 'render-requests',
  body?: unknown,
): Promise<BusinessResponse> {
  return businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/drafts/${encodeURIComponent(draftId)}/${action}`,
    {
      method: 'POST',
      cookie: scope.cookie,
      ...(body === undefined ? {} : { body }),
    },
  )
}

export async function createGenericTask(scope: BusinessScope, body: JsonRecord): Promise<BusinessResponse> {
  return businessRequest(scope.baseUrl, `${projectBase(scope)}/tasks`, {
    method: 'POST',
    cookie: scope.cookie,
    body,
  })
}

export async function taskAction(
  scope: BusinessScope,
  taskId: string,
  action: 'reconcile' | 'approve' | 'cancel' | 'authorization',
  body?: unknown,
): Promise<BusinessResponse> {
  return businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/tasks/${encodeURIComponent(taskId)}/${action}`,
    {
      method: 'POST',
      cookie: scope.cookie,
      ...(body === undefined ? {} : { body }),
    },
  )
}

export async function getTask(scope: BusinessScope, taskId: string): Promise<JsonRecord> {
  const response = await businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/tasks/${encodeURIComponent(taskId)}`,
    { cookie: scope.cookie },
  )
  return expectStatus(response, [200], '读取任务')
}

export async function listTasks(scope: BusinessScope): Promise<JsonRecord> {
  const response = await businessRequest(scope.baseUrl, `${projectBase(scope)}/tasks`, {
    cookie: scope.cookie,
  })
  return expectStatus(response, [200], '列出任务')
}

export async function taskEvents(scope: BusinessScope, taskId: string): Promise<JsonRecord[]> {
  const response = await businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/tasks/${encodeURIComponent(taskId)}/events`,
    { cookie: scope.cookie },
  )
  const body = expectStatus(response, [200], '读取任务事件')
  return Array.isArray(body.events) ? body.events.filter(isRecord) : []
}

export async function sourceReadiness(scope: BusinessScope, body: JsonRecord): Promise<BusinessResponse> {
  return businessRequest(scope.baseUrl, `${projectBase(scope)}/frame-jobs/source-readiness`, {
    method: 'POST',
    cookie: scope.cookie,
    body,
  })
}

export async function createFrameJob(scope: BusinessScope, body: JsonRecord): Promise<BusinessResponse> {
  return businessRequest(scope.baseUrl, `${projectBase(scope)}/frame-jobs`, {
    method: 'POST',
    cookie: scope.cookie,
    body,
  })
}

export async function getFrameJob(scope: BusinessScope, jobId: string): Promise<JsonRecord> {
  const response = await businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/frame-jobs/${encodeURIComponent(jobId)}`,
    { cookie: scope.cookie },
  )
  return expectStatus(response, [200], '读取取帧任务')
}

export async function frameJobAction(
  scope: BusinessScope,
  jobId: string,
  action: 'reconcile' | 'cancel' | 'authorization',
  body?: unknown,
): Promise<BusinessResponse> {
  return businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/frame-jobs/${encodeURIComponent(jobId)}/${action}`,
    {
      method: 'POST',
      cookie: scope.cookie,
      ...(body === undefined ? {} : { body }),
    },
  )
}

export async function frameJobEvents(scope: BusinessScope, jobId: string): Promise<JsonRecord[]> {
  const response = await businessRequest(
    scope.baseUrl,
    `${projectBase(scope)}/frame-jobs/${encodeURIComponent(jobId)}/events`,
    { cookie: scope.cookie },
  )
  const body = expectStatus(response, [200], '读取取帧事件')
  return Array.isArray(body.events) ? body.events.filter(isRecord) : []
}
