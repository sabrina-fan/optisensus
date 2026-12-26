import assert from 'node:assert/strict'
import type { CanvasDocument } from '../../src/canvas/index.ts'
import type { ApiResponse } from './identity-http-client.mts'
import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'

export type AssistantGrant = {
  id: string
  canvasId: string
  allowedTools: string[]
  allowedNodeIds: string[]
  status: 'active' | 'revoked'
  revision: number
  createdAt: string
  updatedAt: string
  revokedAt: string | null
}

export type AssistantChange = {
  id: string
  canvasId: string
  grantId: string
  baseVersion: number
  status: 'pending' | 'applied' | 'rejected' | 'undone'
  summary: string
  operations: unknown[]
  preview: {
    addedNodeIds: string[]
    updatedNodeIds: string[]
    removedNodeIds: string[]
    addedEdgeIds: string[]
    removedEdgeIds: string[]
  }
  appliedVersion: number | null
  createdAt: string
  updatedAt: string
  confirmedAt: string | null
  undoneAt: string | null
}

export type AssistantCanvas = {
  id: string
  name: string
  version: number
  document: CanvasDocument
}

export function canvasDoc(): CanvasDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: false,
    nodes: [
      {
        id: 'text-1',
        type: 'text',
        title: '合成笔记',
        position: { x: 0, y: 0 },
        width: 340,
        height: 240,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'text' },
          { id: 'out', direction: 'output', mediaType: 'text' },
        ],
        metadata: { content: '合成正文', status: 'success', fontSize: 14 },
      },
      {
        id: 'text-2',
        type: 'text',
        title: '第二段',
        position: { x: 420, y: 0 },
        width: 340,
        height: 240,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'text' },
          { id: 'out', direction: 'output', mediaType: 'text' },
        ],
        metadata: { content: '第二段正文', status: 'success', fontSize: 14 },
      },
    ],
    edges: [{ id: 'edge-1', fromNodeId: 'text-1', fromPortId: 'out', toNodeId: 'text-2', toPortId: 'in' }],
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

export function groupCanvasDoc(): CanvasDocument {
  const doc = canvasDoc()
  return {
    ...doc,
    nodes: [
      {
        id: 'node-a',
        type: 'text',
        title: '成员甲',
        position: { x: 0, y: 0 },
        width: 340,
        height: 240,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'text' },
          { id: 'out', direction: 'output', mediaType: 'text' },
        ],
        metadata: { content: '成员甲正文', status: 'success', fontSize: 14, groupId: 'group-g' },
      },
      {
        id: 'node-b',
        type: 'text',
        title: '成员乙',
        position: { x: 420, y: 0 },
        width: 340,
        height: 240,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'text' },
          { id: 'out', direction: 'output', mediaType: 'text' },
        ],
        metadata: { content: '成员乙正文', status: 'success', fontSize: 14, groupId: 'group-g' },
      },
      {
        id: 'group-g',
        type: 'group',
        title: '合成分组',
        position: { x: -40, y: -40 },
        width: 840,
        height: 320,
        ports: [],
        metadata: { status: 'idle' },
      },
    ],
    edges: [],
  }
}

function workspaceBase(group: Pick<ModelScenario['group'], 'workspaceId'>): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/ic`
}

export function canvasBase(group: ModelScenario['group'], canvasId?: string): string {
  const base = `${workspaceBase(group)}/canvases`
  return canvasId === undefined ? base : `${base}/${canvasId}`
}

export function assistantPath(group: ModelScenario['group'], canvasId: string, suffix: string): string {
  return `${canvasBase(group, canvasId)}/assistant${suffix}`
}

export async function apiCall(
  harness: ModelHarness,
  sc: ModelScenario,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<ApiResponse> {
  return harness.request(path, { cookie: sc.group.account.cookie, ...options })
}

export async function createAssistantCanvas(
  harness: ModelHarness,
  sc: ModelScenario,
  name = '合成画布助手验收画布',
): Promise<AssistantCanvas> {
  return createAssistantCanvasWithDocument(harness, sc, canvasDoc(), name)
}

export async function createGroupAssistantCanvas(
  harness: ModelHarness,
  sc: ModelScenario,
): Promise<AssistantCanvas> {
  return createAssistantCanvasWithDocument(harness, sc, groupCanvasDoc(), '合成画布助手分组验收画布')
}

export async function createAssistantCanvasWithDocument(
  harness: ModelHarness,
  sc: ModelScenario,
  document: CanvasDocument,
  name: string,
): Promise<AssistantCanvas> {
  const response = await apiCall(harness, sc, canvasBase(sc.group), {
    method: 'POST',
    body: { name, document },
  })
  assert.equal(response.status, 201, response.text)
  const body = response.body as { status: string; canvas: AssistantCanvas }
  assert.equal(body.status, 'ok')
  return body.canvas
}

export async function openAssistantCanvas(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
): Promise<AssistantCanvas> {
  const response = await apiCall(harness, sc, canvasBase(sc.group, canvasId))
  assert.equal(response.status, 200, response.text)
  return (response.body as { canvas: AssistantCanvas }).canvas
}

export async function createGrant(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  input: { allowedTools: string[]; allowedNodeIds: string[] },
  cookie?: string,
): Promise<{ grant: AssistantGrant; token: string; response: ApiResponse }> {
  const response = await harness.request(assistantPath(sc.group, canvasId, '/grants'), {
    method: 'POST',
    cookie: cookie ?? sc.group.account.cookie,
    body: input,
  })
  assert.equal(response.status, 201, response.text)
  const body = response.body as { status: string; grant: AssistantGrant; token: string }
  assert.equal(body.status, 'ok')
  return { grant: body.grant, token: body.token, response }
}

export async function listGrants(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  cookie?: string,
): Promise<AssistantGrant[]> {
  const response = await harness.request(assistantPath(sc.group, canvasId, '/grants'), {
    cookie: cookie ?? sc.group.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  return (response.body as { grants: AssistantGrant[] }).grants
}

export async function revokeGrant(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  grantId: string,
  options: { body?: Record<string, unknown>; cookie?: string } = {},
): Promise<ApiResponse> {
  return harness.request(assistantPath(sc.group, canvasId, `/grants/${grantId}/revoke`), {
    method: 'POST',
    cookie: options.cookie ?? sc.group.account.cookie,
    body: options.body ?? {},
  })
}

export async function runAssistant(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  body: Record<string, unknown>,
  cookie?: string,
): Promise<ApiResponse> {
  return harness.request(assistantPath(sc.group, canvasId, '/run'), {
    method: 'POST',
    cookie: cookie ?? sc.group.account.cookie,
    body,
  })
}

export async function listChanges(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  query = '',
  cookie?: string,
): Promise<AssistantChange[]> {
  const response = await harness.request(assistantPath(sc.group, canvasId, `/changes${query}`), {
    cookie: cookie ?? sc.group.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  return (response.body as { changes: AssistantChange[] }).changes
}

export async function confirmChange(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  changeId: string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return harness.request(assistantPath(sc.group, canvasId, `/changes/${changeId}/confirm`), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body,
  })
}

export async function undoChange(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  changeId: string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return harness.request(assistantPath(sc.group, canvasId, `/changes/${changeId}/undo`), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body,
  })
}

export async function rejectChange(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  changeId: string,
): Promise<ApiResponse> {
  return harness.request(assistantPath(sc.group, canvasId, `/changes/${changeId}/reject`), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: {},
  })
}

export async function listAudit(
  harness: ModelHarness,
  sc: ModelScenario,
  canvasId: string,
  query = '',
): Promise<Record<string, unknown>[]> {
  const response = await harness.request(assistantPath(sc.group, canvasId, `/audit${query}`), {
    cookie: sc.group.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  return (response.body as { audit: Record<string, unknown>[] }).audit
}

export async function mcpCall(
  harness: ModelHarness,
  body: unknown,
  token?: string,
  headers: Record<string, string> = {},
): Promise<ApiResponse> {
  return harness.request('/v1/mcp/canvas', {
    method: 'POST',
    body,
    headers: {
      ...headers,
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
  })
}

export function rpc(method: string, params?: Record<string, unknown>, id: string | number = 'rpc-1') {
  return {
    jsonrpc: '2.0',
    id,
    method,
    ...(params === undefined ? {} : { params }),
  }
}

export function assertAssistantError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  assert.deepEqual(response.body, { code, message: (response.body as { message: string }).message })
}

export function assertNoInternalLeak(response: ApiResponse, extra: readonly string[] = []): void {
  for (const field of [
    'ownerNamespace',
    'owner_namespace',
    'tokenHash',
    'token_hash',
    'userId',
    'user_id',
    'workspaceId',
    'workspace_id',
  ]) {
    assert.ok(!response.text.includes(field), `响应不得泄露内部字段 ${field}`)
  }
  for (const secret of extra) assert.ok(!response.text.includes(secret), `响应不得泄露 ${secret}`)
}
