import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { seedLProfiles } from './mp-005-l-fixtures.mts'
import type { ModelHarness, ModelScenario } from './mp-005-harness.mts'

export const templateSnapshot = {
  schema: 'optisensus.image-workflow/v1',
  variables: [
    { key: 'subject', label: '主题', required: true },
    { key: 'style', label: '风格', required: false, defaultValue: '水彩' },
  ],
  promptTemplate: '{{style}}风格的{{subject}}',
}

export function workbenchBase(sc: ModelScenario, workbench = 'ic'): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${workbench}`
}

export function imageWorkflowsPath(sc: ModelScenario, projectId: string): string {
  return `${workbenchBase(sc)}/projects/${projectId}/image-workflows`
}

export function documentWithConfig(config: unknown, nodeId = 'config-node', type = 'config') {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    showImageInfo: false,
    nodes: [
      {
        id: nodeId,
        type,
        title: '图片工作流配置',
        position: { x: 10, y: 20 },
        width: 260,
        height: 160,
        metadata: { imageWorkflowConfig: config },
      },
    ],
    edges: [],
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: false, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

export function assertNoLeak(response: ApiResponse, sc: ModelScenario): void {
  for (const forbidden of [
    'workspaceId',
    'ownerNamespace',
    'createdByUserId',
    'requestHash',
    'idempotencyKey',
    sc.group.namespace,
  ]) {
    assert.ok(!response.text.includes(forbidden), `响应泄露内部字段 ${forbidden}: ${response.text}`)
  }
}

export function assertError(response: ApiResponse, status: number, code: string, sc?: ModelScenario): void {
  assert.equal(response.status, status, response.text)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  if (sc) assertNoLeak(response, sc)
}

export async function seedScenario(harness: ModelHarness): Promise<ModelScenario> {
  const sc = await harness.newScenario('ic')
  seedLProfiles(harness.simulator, sc.group.namespace)
  return sc
}

export async function createTemplate(
  harness: ModelHarness,
  sc: ModelScenario,
  name: string,
  snapshot: unknown = templateSnapshot,
): Promise<{ templateId: string; version: number; snapshotHash: string }> {
  const response = await harness.request(`${workbenchBase(sc)}/templates`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { kind: 'workflow', name, snapshot },
  })
  assert.equal(response.status, 201, response.text)
  return (response.body as { template: { templateId: string; version: number; snapshotHash: string } })
    .template
}

export async function createCanvas(
  harness: ModelHarness,
  sc: ModelScenario,
  name: string,
  document: unknown,
): Promise<{ id: string; version: number }> {
  const response = await harness.request(`${workbenchBase(sc)}/canvases`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { name, document },
  })
  assert.equal(response.status, 201, response.text)
  return (response.body as { canvas: { id: string; version: number } }).canvas
}

export type Setup = {
  readonly sc: ModelScenario
  readonly projectId: string
  readonly templateId: string
  readonly templateVersion: number
  readonly snapshotHash: string
  readonly canvasId: string
  readonly bindingId: string
}

export async function setup(
  harness: ModelHarness,
  config: Record<string, unknown>,
  label = 'ic006',
): Promise<Setup> {
  const sc = await seedScenario(harness)
  const project = await harness.createProject(sc, `${label} 图片工作流项目`)
  const template = await createTemplate(harness, sc, `${label} 模板`)
  const canvas = await createCanvas(harness, sc, `${label} 画布`, documentWithConfig(config))
  const bindingResponse = await harness.request(`${imageWorkflowsPath(sc, project.id)}/bindings`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: {
      templateId: template.templateId,
      templateVersion: 1,
      canvasId: canvas.id,
      nodeId: 'config-node',
      expectedCanvasVersion: canvas.version,
    },
  })
  assert.equal(bindingResponse.status, 201, bindingResponse.text)
  assertNoLeak(bindingResponse, sc)
  const binding = (
    bindingResponse.body as {
      binding: { bindingId: string; templateVersion: number; canvasVersion: number }
    }
  ).binding
  assert.equal(binding.templateVersion, 1)
  assert.equal(binding.canvasVersion, 2)
  return {
    sc,
    projectId: project.id,
    templateId: template.templateId,
    templateVersion: template.version,
    snapshotHash: template.snapshotHash,
    canvasId: canvas.id,
    bindingId: binding.bindingId,
  }
}

export type RunView = {
  runId: string
  bindingId: string
  templateId: string
  templateVersion: number
  templateSnapshotHash: string
  canvasVersion: number
  status: string
  progress: Record<string, number>
  items: {
    itemId: string
    position: number
    label: string
    variables: Record<string, string>
    prompt: string
    status: string
    invocation: { invocationId: string; status: string; modelId: string; provider: string } | null
    result: {
      generation: { kind: string; artifacts: { mediaType: string }[] }
      registered: { assetId: string; version: { versionId: string; sha256: string } }[]
    } | null
    error: { code: string; message: string } | null
  }[]
}

export function runOf(response: ApiResponse, status = 200): RunView {
  assert.equal(response.status, status, response.text)
  const body = response.body as { status: string; replayed?: boolean; run: RunView }
  assert.equal(body.status, 'ok')
  assert.ok(body.run)
  return body.run
}

export function progressOf(run: RunView): number[] {
  const progress = run.progress
  return [
    progress.total ?? 0,
    progress.pending ?? 0,
    progress.running ?? 0,
    progress.succeeded ?? 0,
    progress.failed ?? 0,
    progress.cancelled ?? 0,
  ]
}

export function runBody(setupState: Setup, idempotencyKey: string, items?: unknown[]) {
  return {
    bindingId: setupState.bindingId,
    idempotencyKey,
    items: items ?? [
      { label: '湖面第一张', variables: { subject: '湖面' } },
      { label: '山峦第二张', variables: { subject: '山峦', style: '油画' } },
    ],
  }
}

export async function startRun(
  harness: ModelHarness,
  state: Setup,
  idempotencyKey: string,
  items?: unknown[],
): Promise<ApiResponse> {
  return harness.request(`${imageWorkflowsPath(state.sc, state.projectId)}/runs`, {
    method: 'POST',
    cookie: state.sc.group.account.cookie,
    body: runBody(state, idempotencyKey, items),
  })
}
