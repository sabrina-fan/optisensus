import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { AssetTestContext } from './assets-http-scenarios.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'

export type DraftReferenceView = {
  referenceId: string
  assetId: string
  versionId: string
  state: string
  publishable: boolean
  position: number
  message: string
}

export type DraftVersionHistory = {
  version: number
  title: string
  text: string
  referenceCount: number
  current: boolean
  createdAt: string
}

export type DraftView = {
  draftId: string
  projectId: string
  title: string
  status: 'draft' | 'published'
  currentVersion: number
  publishedVersion: number | null
  publishedAt: string | null
  authorization: {
    state: 'active' | 'expired'
    expiresAt: string
    playbackPaused: boolean
    downloadPaused: boolean
  }
  referencesConfirmed: boolean
  publishable: boolean
  renderable: boolean
  referenceCount: number
  pendingReferenceCount: number
  needsReselectCount: number
  references: DraftReferenceView[]
  versions: DraftVersionHistory[]
  renderRequests: {
    requestId: string
    version: number
    requestKey: string
    status: string
    createdAt: string
  }[]
  createdAt: string
  updatedAt: string
}

export type DraftSummaryView = Omit<DraftView, 'references' | 'versions' | 'renderRequests' | 'createdAt'>

export type DraftGrantResult = {
  status: number
  body: {
    status: string
    grant: {
      referenceId: string
      url: string
      method: string
      expiresAt: string
      purpose: string
      versionId: string
    }
  }
}

const hiddenFields = [
  'ownerNamespace',
  'owner_namespace',
  'workspaceId',
  'workspace_id',
  'createdByUserId',
  'created_by_user_id',
]

export function draftsPath(group: SyntheticGroup, project: ProjectIdentity): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${project.id}/drafts`
}

const assetHiddenFields = [
  'objectKey',
  'object_key',
  'storageKey',
  'storage_key',
  'bucketRoot',
  'signingSecret',
  'serviceJwt',
  'Authorization',
]

export function assertNoDraftLeak(response: ApiResponse, secrets: readonly string[] = []): void {
  for (const field of [...hiddenFields, ...assetHiddenFields]) {
    assert.ok(!response.text.includes(field), `响应不得包含内部字段 ${field}`)
  }
  for (const secret of secrets) assert.ok(!response.text.includes(secret), `响应不得泄露 ${secret}`)
  assert.ok(!/final\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含内部对象路径')
  assert.ok(!/parts\/[0-9a-f]{8,}/u.test(response.text), '响应不得包含分片对象路径')
  assert.ok(!/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/u.test(response.text), '响应不得回显服务令牌')
}

export function assertDraftFailure(
  response: ApiResponse,
  status: number,
  code: string,
  forbidden: readonly string[] = [],
): void {
  assert.equal(response.status, status, `响应状态异常: ${response.text}`)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  for (const text of forbidden) assert.ok(!response.text.includes(text), `拒绝响应不得泄露 ${text}`)
}

function okBody<T>(response: ApiResponse, status: number): T {
  assert.equal(response.status, status, `响应异常: ${response.text}`)
  const body = response.body as { status?: unknown }
  assert.equal(body.status, 'ok')
  assertNoDraftLeak(response)
  return response.body as T
}

export type DraftTarget = {
  ctx: AssetTestContext
  group: SyntheticGroup
  project: ProjectIdentity
}

export type DraftCallOptions = {
  expectedStatus?: number
  cookie?: string
}

export type DraftActionOptions = DraftCallOptions & { body?: unknown }

export async function createDraft(
  target: DraftTarget,
  body: unknown,
  options: DraftCallOptions = {},
): Promise<{ response: ApiResponse; draft: DraftView }> {
  const response = await target.ctx.client.request(draftsPath(target.group, target.project), {
    method: 'POST',
    cookie: options.cookie ?? target.group.account.cookie,
    body: body as Record<string, unknown>,
  })
  const parsed = okBody<{ draft: DraftView }>(response, options.expectedStatus ?? 201)
  return { response, draft: parsed.draft }
}

export async function saveVersion(
  target: DraftTarget,
  draftId: string,
  body: unknown,
  options: DraftCallOptions = {},
): Promise<{ response: ApiResponse; draft: DraftView }> {
  const response = await target.ctx.client.request(
    `${draftsPath(target.group, target.project)}/${draftId}/versions`,
    {
      method: 'POST',
      cookie: options.cookie ?? target.group.account.cookie,
      body: body as Record<string, unknown>,
    },
  )
  const parsed = okBody<{ draft: DraftView }>(response, options.expectedStatus ?? 201)
  return { response, draft: parsed.draft }
}

export async function readDraft(
  target: DraftTarget,
  draftId: string,
  cookie = target.group.account.cookie,
): Promise<{ response: ApiResponse; draft?: DraftView }> {
  const response = await target.ctx.client.request(`${draftsPath(target.group, target.project)}/${draftId}`, {
    cookie,
  })
  if (response.status !== 200) return { response }
  const parsed = okBody<{ draft: DraftView }>(response, 200)
  return { response, draft: parsed.draft }
}

export async function postDraftAction(
  target: DraftTarget,
  draftId: string,
  action: string,
  options: DraftActionOptions = {},
): Promise<ApiResponse> {
  const response = await target.ctx.client.request(
    `${draftsPath(target.group, target.project)}/${draftId}/${action}`,
    {
      method: 'POST',
      cookie: options.cookie ?? target.group.account.cookie,
      ...(options.body === undefined ? {} : { body: options.body as Record<string, unknown> }),
    },
  )
  if (options.expectedStatus !== undefined) okBody(response, options.expectedStatus)
  return response
}

export async function reconcileDraft(
  target: DraftTarget,
  draftId: string,
  expectedStatus = 200,
): Promise<{ outbox: { drained: number; pending: number }; draft: DraftView }> {
  const response = await postDraftAction(target, draftId, 'reconcile', { expectedStatus })
  return okBody<{ outbox: { drained: number; pending: number }; draft: DraftView }>(response, expectedStatus)
}

export async function draftGrant(
  target: DraftTarget,
  draftId: string,
  kind: 'playback-grants' | 'download-grants',
  referenceId: string,
  options: DraftCallOptions = {},
): Promise<DraftGrantResult> {
  const response = await target.ctx.client.request(
    `${draftsPath(target.group, target.project)}/${draftId}/${kind}`,
    {
      method: 'POST',
      cookie: options.cookie ?? target.group.account.cookie,
      body: { referenceId },
    },
  )
  assertNoDraftLeak(response)
  return {
    status: response.status,
    body: okBody<DraftGrantResult['body']>(response, options.expectedStatus ?? 201),
  }
}

export function readGrantRequestCount(platform: AssetsPlatformStub): number {
  return platform.requests.filter((entry) => entry.pathname.endsWith('/read-grants')).length
}
