import { refreshDeniedAccess } from './access-refresh.ts'
import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type { WorkflowCreated, WorkflowDefinition, WorkflowRun, WorkflowSample } from './workflow-types.ts'

export class WorkflowClientError extends Error {
  override readonly name = 'WorkflowClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function workflowBasePath(workspaceId: string, workbench: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/projects/${encodeURIComponent(projectId)}/workflows`
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (init?.method === 'POST') refreshDeniedAccess(response, payload)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'WORKFLOW_REQUEST_FAILED'
    throw new WorkflowClientError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new WorkflowClientError('WORKFLOW_RESPONSE_INVALID', fallback, response.status)
  return payload
}

function runOf(payload: JsonRecord, fallback: string): WorkflowRun {
  const run = payload.run
  if (!run || typeof run !== 'object' || Array.isArray(run)) throw new Error(fallback)
  return run as WorkflowRun
}

export async function fetchWorkflowSample(base: string): Promise<WorkflowSample> {
  const payload = await requestObject(`${base}/samples`, undefined, '工作流样例加载失败')
  const sample = payload.sample
  if (!sample || typeof sample !== 'object' || Array.isArray(sample)) {
    throw new Error('工作流样例响应异常')
  }
  return sample as WorkflowSample
}

export async function fetchWorkflowRuns(base: string): Promise<WorkflowRun[]> {
  const payload = await requestObject(`${base}/runs`, undefined, '工作流运行列表加载失败')
  if (!Array.isArray(payload.runs)) throw new Error('工作流运行响应异常')
  return payload.runs as WorkflowRun[]
}

export async function createWorkflow(
  base: string,
  name: string,
  definition: WorkflowDefinition,
): Promise<WorkflowCreated> {
  const payload = await requestObject(base, postJson({ name, definition }), '工作流创建失败')
  const workflow = payload.workflow
  if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow)) {
    throw new Error('工作流创建响应异常')
  }
  return workflow as WorkflowCreated
}

export async function createWorkflowRun(
  base: string,
  workflowId: string,
  inputs: unknown,
): Promise<WorkflowRun> {
  const payload = await requestObject(
    `${base}/${encodeURIComponent(workflowId)}/runs`,
    postJson({ inputs }),
    '启动工作流运行失败',
  )
  return runOf(payload, '工作流运行响应异常')
}

export async function advanceWorkflowRun(base: string, runId: string): Promise<WorkflowRun> {
  const payload = await requestObject(
    `${base}/runs/${encodeURIComponent(runId)}/advance`,
    { method: 'POST', headers: { Accept: 'application/json' } },
    '刷新工作流运行失败',
  )
  return runOf(payload, '工作流运行响应异常')
}

export async function resumeWorkflowRun(base: string, runId: string): Promise<WorkflowRun> {
  const payload = await requestObject(
    `${base}/runs/${encodeURIComponent(runId)}/resume`,
    { method: 'POST', headers: { Accept: 'application/json' } },
    '恢复工作流运行失败',
  )
  return runOf(payload, '工作流运行响应异常')
}

export async function decideWorkflowStep(
  base: string,
  runId: string,
  stepId: string,
  decision: 'approve' | 'reject',
): Promise<WorkflowRun> {
  const payload = await requestObject(
    `${base}/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepId)}/decision`,
    postJson({ decision }),
    '提交审批决定失败',
  )
  return runOf(payload, '工作流运行响应异常')
}

function summary(value: unknown) {
  const row = asRecord(value)
  if (
    !row ||
    typeof row.workflowId !== 'string' ||
    typeof row.name !== 'string' ||
    typeof row.latestVersion !== 'number' ||
    (row.runnable !== undefined && typeof row.runnable !== 'boolean')
  )
    throw Error('工作流版本无效')
  return {
    workflowId: row.workflowId,
    name: row.name,
    latestVersion: row.latestVersion,
    runnable: row.runnable,
  }
}
export async function listPublished(base: string) {
  const data = await requestObject(base, undefined, '工作流列表读取失败')
  if (!Array.isArray(data.workflows)) throw Error('工作流列表无效')
  return data.workflows.map(summary)
}
export async function readPublished(base: string, key: string) {
  const data = await requestObject(base + '/' + encodeURIComponent(key), undefined, '读取定义失败')
  const row = asRecord(data.workflow)
  if (!row || !asRecord(row.definition)) throw Error('无法读取工作流定义')
  return { ...summary(row), definition: row.definition }
}
export async function publishDefinition(
  base: string,
  name: string,
  definition: unknown,
  current?: { workflowId: string; latestVersion: number },
) {
  const path = current ? base + '/' + encodeURIComponent(current.workflowId) + '/versions' : base
  const body = current ? { expectedVersion: current.latestVersion, definition } : { name, definition }
  const result = await requestObject(path, postJson(body), '工作流发布失败')
  return summary(result.workflow)
}
