import { refreshDeniedAccess } from './access-refresh.ts'
import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type {
  CanvasDetail,
  CanvasSummary,
  ImageWorkflowBinding,
  ImageWorkflowRun,
  WorkflowTemplateDetail,
  WorkflowTemplateSummary,
} from './image-workflow-types.ts'

export class ImageWorkflowClientError extends Error {
  override readonly name = 'ImageWorkflowClientError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function imageWorkflowBasePath(workspaceId: string, workbench: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/projects/${encodeURIComponent(projectId)}/image-workflows`
}

export function workbenchTemplatesBasePath(workspaceId: string, workbench: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/templates`
}

export function workbenchCanvasesBasePath(workspaceId: string, workbench: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/${encodeURIComponent(workbench)}/canvases`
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
  if (!response.ok) {
    if (init?.method === 'POST') refreshDeniedAccess(response, payload)
    const code = typeof payload?.code === 'string' ? payload.code : 'IMAGE_WORKFLOW_REQUEST_FAILED'
    throw new ImageWorkflowClientError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) {
    throw new ImageWorkflowClientError('IMAGE_WORKFLOW_RESPONSE_INVALID', fallback, response.status)
  }
  return payload
}

async function requestList(path: string, key: string, fallback: string): Promise<unknown[]> {
  const payload = await requestObject(path, undefined, fallback)
  const items = payload[key]
  if (!Array.isArray(items)) {
    throw new ImageWorkflowClientError('IMAGE_WORKFLOW_RESPONSE_INVALID', fallback, 200)
  }
  return items
}

function requiredField<T>(payload: JsonRecord, key: string, fallback: string): T {
  const value = payload[key]
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ImageWorkflowClientError('IMAGE_WORKFLOW_RESPONSE_INVALID', fallback, 200)
  }
  return value as T
}

export async function fetchWorkflowTemplates(templatesBase: string): Promise<WorkflowTemplateSummary[]> {
  const items = await requestList(`${templatesBase}?kind=workflow`, 'templates', '图片工作流模板列表加载失败')
  return items as WorkflowTemplateSummary[]
}

export async function fetchTemplateVersion(
  templatesBase: string,
  templateId: string,
  version: number,
): Promise<WorkflowTemplateDetail> {
  const query = `kind=workflow&version=${encodeURIComponent(String(version))}&purpose=historical`
  const payload = await requestObject(
    `${templatesBase}/${encodeURIComponent(templateId)}?${query}`,
    undefined,
    '图片工作流模板版本加载失败',
  )
  return requiredField<WorkflowTemplateDetail>(payload, 'template', '图片工作流模板版本响应异常')
}

export async function fetchWorkflowCanvases(canvasesBase: string): Promise<CanvasSummary[]> {
  const items = await requestList(canvasesBase, 'canvases', '画布列表加载失败')
  return items as CanvasSummary[]
}

export async function openWorkflowCanvas(canvasesBase: string, canvasId: string): Promise<CanvasDetail> {
  const payload = await requestObject(
    `${canvasesBase}/${encodeURIComponent(canvasId)}`,
    undefined,
    '画布详情加载失败',
  )
  return requiredField<CanvasDetail>(payload, 'canvas', '画布详情响应异常')
}

export async function fetchImageWorkflowBindings(base: string): Promise<ImageWorkflowBinding[]> {
  const items = await requestList(`${base}/bindings`, 'bindings', '图片工作流绑定列表加载失败')
  return items as ImageWorkflowBinding[]
}

export async function createImageWorkflowBinding(
  base: string,
  input: {
    templateId: string
    templateVersion: number
    canvasId: string
    nodeId: string
    expectedCanvasVersion: number
  },
): Promise<ImageWorkflowBinding> {
  const payload = await requestObject(`${base}/bindings`, postJson(input), '绑定图片工作流配置节点失败')
  return requiredField<ImageWorkflowBinding>(payload, 'binding', '图片工作流绑定响应异常')
}

export async function fetchImageWorkflowRuns(base: string): Promise<ImageWorkflowRun[]> {
  const items = await requestList(`${base}/runs`, 'runs', '图片工作流运行历史加载失败')
  return items as ImageWorkflowRun[]
}

type RunInputItem = { label?: string; variables: Record<string, string>; seriesPrompt?: string }

type RunInput = { bindingId: string; idempotencyKey: string; items: RunInputItem[] }

function runBody(input: RunInput) {
  const { bindingId, idempotencyKey } = input
  const items = input.items.map(({ label, ...item }) =>
    label?.trim() ? { ...item, label: label.trim() } : item,
  )
  const single = items.length === 1 && items[0]?.seriesPrompt === undefined
  return { bindingId, idempotencyKey, ...(single ? { item: items[0] } : { items }) }
}

export function previewImageWorkflowRun(base: string, input: RunInput) {
  return requestObject(`${base}/runs/preview`, postJson(runBody(input)), '图片工作流请求失败')
}

export async function createImageWorkflowRun(
  base: string,
  input: RunInput,
  previewFingerprint?: string,
): Promise<{ replayed: boolean; run: ImageWorkflowRun }> {
  const body = { ...runBody(input), previewFingerprint }
  const payload = await requestObject(`${base}/runs`, postJson(body), '运行图片工作流失败')
  const run = requiredField<ImageWorkflowRun>(payload, 'run', '图片工作流运行响应异常')
  if (typeof run.runId !== 'string' || !run.runId.trim() || run.bindingId !== input.bindingId)
    throw new ImageWorkflowClientError('IMAGE_WORKFLOW_RESPONSE_INVALID', '图片工作流运行响应异常', 200)
  return { replayed: payload.replayed === true, run }
}

export async function refreshImageWorkflowRun(base: string, runId: string): Promise<ImageWorkflowRun> {
  const payload = await requestObject(
    `${base}/runs/${encodeURIComponent(runId)}/refresh`,
    postJson({}),
    '刷新图片工作流运行失败',
  )
  return requiredField<ImageWorkflowRun>(payload, 'run', '图片工作流刷新响应异常')
}

export async function checkImageWorkflowItem(
  base: string,
  runId: string,
  itemId: string,
): Promise<ImageWorkflowRun> {
  const path = `${base}/runs/${encodeURIComponent(runId)}/items/${encodeURIComponent(itemId)}/check`
  const payload = await requestObject(path, postJson({}), '查单图片工作流运行项失败')
  return requiredField<ImageWorkflowRun>(payload, 'run', '图片工作流查单响应异常')
}

export async function cancelImageWorkflowItem(
  base: string,
  runId: string,
  itemId: string,
): Promise<ImageWorkflowRun> {
  const path = `${base}/runs/${encodeURIComponent(runId)}/items/${encodeURIComponent(itemId)}/cancel`
  const payload = await requestObject(path, postJson({}), '取消图片工作流运行项失败')
  return requiredField<ImageWorkflowRun>(payload, 'run', '图片工作流取消响应异常')
}

export type WorkflowDesign = {
  name: string
  snapshot: import('./image-workflow-types.ts').ImageWorkflowTemplateSnapshot
}
export async function requestDesign(base: string, input: unknown) {
  const payload = await requestObject(base + '/drafts', postJson(input), '工作流起草失败')
  return requiredField<WorkflowDesign>(payload, 'template', '工作流草稿响应异常')
}
export async function planSeries(base: string, input: unknown) {
  const payload = await requestObject(base + '/drafts', postJson(input), '系列规划失败')
  const drafts: unknown = payload.drafts
  if (
    !Array.isArray(drafts) ||
    drafts.length === 0 ||
    !drafts.every(
      (d: unknown): d is { title: string; prompt: string } =>
        typeof d === 'object' &&
        d !== null &&
        'prompt' in d &&
        'title' in d &&
        typeof d.prompt === 'string' &&
        typeof d.title === 'string',
    )
  )
    throw new ImageWorkflowClientError('IMAGE_WORKFLOW_RESPONSE_INVALID', '系列草稿响应异常', 200)
  return drafts
}
export async function saveDesign(base: string, design: WorkflowDesign) {
  const payload = await requestObject(
    base,
    postJson({ kind: 'workflow', name: design.name, snapshot: design.snapshot }),
    '保存模板失败',
  )
  return requiredField<WorkflowTemplateDetail>(payload, 'template', '保存模板响应异常')
}

export async function retryImageWorkflowItem(base: string, runId: string, itemId: string) {
  const path = base + '/runs/' + encodeURIComponent(runId) + '/items/' + encodeURIComponent(itemId) + '/retry'
  return requiredField<ImageWorkflowRun>(
    await requestObject(path, postJson({}), '重试失败'),
    'run',
    '重试响应异常',
  )
}

type ProjectImage = {
  id: string
  name: string
  status: string
  currentVersion: { versionId: string; contentType: string } | null
}

export async function projectImages(base: string) {
  const assets = (await requestList(
    base.replace(/\/image-workflows$/u, '/assets'),
    'assets',
    '参考图加载失败',
  )) as ProjectImage[]
  return assets.flatMap(({ id, name, currentVersion: version, status }) =>
    status === 'active' && version && /^image\/(png|jpe?g|webp)(;|$)/iu.test(version.contentType)
      ? [{ assetId: id, name, versionId: version.versionId }]
      : [],
  )
}
