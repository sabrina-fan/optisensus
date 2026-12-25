import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type {
  JmBudgetView,
  JmGenerateView,
  JmModelView,
  JmModelsView,
  JmReadGrantView,
  JmTaskSummaryView,
  JmTaskView,
} from './jm-http-types.mts'

const hiddenJmFields = [
  'ownerNamespace',
  'owner_namespace',
  'objectKey',
  'object_key',
  'storageKey',
  'storage_key',
  'bucketRoot',
  'signingSecret',
  'serviceJwt',
  'Authorization',
  'Bearer ',
]

export function assertJmSafe(
  response: ApiResponse,
  group: SyntheticGroup,
  extra: readonly string[] = [],
): void {
  for (const field of hiddenJmFields) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const text of [group.namespace, group.workspaceId, group.account.userId, ...extra]) {
    assert.ok(!response.text.includes(text), `响应不得泄露 ${text}`)
  }
  assert.ok(!/final\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含内部对象路径')
  assert.ok(!/parts\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含分片对象路径')
  assert.ok(!/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/u.test(response.text), '响应不得回显服务令牌')
}

export function taskOf(response: ApiResponse, status = 201): JmTaskView {
  assert.equal(response.status, status, `任务响应异常: ${response.text}`)
  const body = response.body as { status?: string; task?: JmTaskView }
  assert.equal(body.status, 'ok')
  assert.ok(body.task, '响应应包含 task')
  return body.task
}

export function tasksOf(response: ApiResponse, status = 200): JmTaskSummaryView[] {
  assert.equal(response.status, status, `任务列表响应异常: ${response.text}`)
  const body = response.body as { status?: string; tasks?: JmTaskSummaryView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.tasks))
  return body.tasks
}

export function modelsOf(response: ApiResponse, status = 200): JmModelsView {
  assert.equal(response.status, status, `模型列表响应异常: ${response.text}`)
  const body = response.body as {
    status?: string
    purpose?: string
    models?: JmModelView[]
    budget?: JmBudgetView
  }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.models))
  assert.ok(body.budget && Array.isArray(body.budget.accounts))
  return { purpose: body.purpose ?? '', models: body.models, budget: body.budget }
}

export function generateOf(response: ApiResponse, status = 200): JmGenerateView {
  assert.equal(response.status, status, `生成前检查响应异常: ${response.text}`)
  const body = response.body as JmGenerateView & { status?: string }
  assert.equal(body.status, 'ok')
  assert.equal(body.ready, true)
  assert.ok(body.task)
  assert.ok(body.model)
  assert.equal(typeof body.message, 'string')
  return body
}

export function grantOf(response: ApiResponse, status = 200): JmReadGrantView {
  assert.equal(response.status, status, `读取授权响应异常: ${response.text}`)
  const body = response.body as { status?: string; grant?: JmReadGrantView }
  assert.equal(body.status, 'ok')
  assert.ok(body.grant, '响应应包含 grant')
  return body.grant
}

export function assertJmError(
  response: ApiResponse,
  group: SyntheticGroup,
  status: number,
  code: string,
): void {
  assertJmSafe(response, group)
  assert.equal(response.status, status, `错误响应状态不符: ${response.text}`)
  const body = response.body as Record<string, unknown>
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.ok(String(body.message).length > 0)
}
