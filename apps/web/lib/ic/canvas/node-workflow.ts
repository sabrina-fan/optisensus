import { openCanvas, saveCanvasDocument } from '../../canvas-archive-client.ts'
import type { CanvasNode, CanvasProject } from '../../canvas-archive-types.ts'
import { sha256Hex } from '../../canvas-archive-wire.ts'
import { asRecord } from '../../identity-client.ts'
import {
  requestImageJson,
  imageCreationModelsBase,
  imageCreationProjectBase,
} from '../../image-creation-http.ts'
import { parseModelInvocation } from '../../model-settings-model.ts'
import { field } from './canvas-node-plan.ts'
import { draftFields } from './node-prompt.ts'
import { workflowCatalog, workflowChoice, workflowInput, type WorkflowChoice } from './node-workflow-plan.ts'

type Context = { workspaceId: string; canvas: CanvasProject; nodeId: string; projectId: string }
type Request = ReturnType<typeof workflowInput> & { idempotencyKey: string }

async function request(path: string, body?: Request) {
  const result = await requestImageJson(
    path,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
  if (!result.ok) throw new Error(result.error.message)
  return result.payload
}

export async function listNodeWorkflows(workspaceId: string) {
  return workflowCatalog(
    await request(imageCreationModelsBase(workspaceId) + '/capabilities?purpose=media.generate'),
  )
}

async function current(ctx: Context) {
  const result = await openCanvas(ctx.workspaceId, ctx.canvas.id)
  if (!result.ok) throw new Error(result.error.message)
  const canvas = result.value
  if (canvas.id !== ctx.canvas.id || canvas.version !== ctx.canvas.version || canvas.status !== 'active')
    throw new Error('画布已变更，请刷新后核对连线')
  const node = canvas.document.nodes.find((n) => n.id === ctx.nodeId)
  if (!node) throw new Error('来源节点已删除')
  return { canvas, node }
}

async function write(ctx: Context, canvas: CanvasProject, node: CanvasNode) {
  const nodes = canvas.document.nodes.map((n) => (n.id === node.id ? node : n))
  const result = await saveCanvasDocument(ctx.workspaceId, canvas.id, canvas.version, {
    ...canvas.document,
    nodes,
  })
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

async function authorized(ctx: Context, ref: unknown) {
  if (!ctx.projectId) throw new Error('请选择可写项目')
  const choice = workflowChoice(await listNodeWorkflows(ctx.workspaceId), ref)
  if (!choice) throw new Error('工作流版本已下线、已换版或授权已撤销，请重新选择')
  return choice
}

async function prepare(
  ctx: Context,
  canvas: CanvasProject,
  node: CanvasNode,
  choice: WorkflowChoice,
  draft?: string,
) {
  const input = workflowInput(canvas, node, choice, draft)
  const scope = [ctx.workspaceId, ctx.projectId, canvas.id, node.id, input]
  const idempotencyKey = 'ic-workflow-' + (await sha256Hex(new TextEncoder().encode(JSON.stringify(scope))))
  return { ...input, idempotencyKey }
}

export async function saveNodeWorkflow(ctx: Context, choice: WorkflowChoice | null, draft: string) {
  const { canvas, node } = await current(ctx)
  const metadata = { ...node.metadata }
  if (choice) {
    const selected = await authorized(ctx, choice.binding)
    const body = await prepare(ctx, canvas, node, selected, draft)
    metadata.workflowRef = { ...selected.binding, projectId: ctx.projectId, requestKey: body.idempotencyKey }
    Object.assign(metadata, draftFields(node, draft))
  } else {
    delete metadata.workflowRef
  }
  return write(ctx, canvas, { ...node, metadata })
}

function validatePlan(payload: Record<string, unknown>, body: Request) {
  const plan = asRecord(payload.preflight)
  if (
    plan?.kind !== 'workflow' ||
    plan.count !== 1 ||
    plan.profileKey !== body.profileKey ||
    plan.configVersion !== body.expectedModel.configVersion ||
    !matches(plan.workflow, body.workflow) ||
    !matches(plan.parameters, body.parameters) ||
    !sameReferences(plan.references, body)
  )
    throw new Error('工作流预检与当前节点不一致')
}

function matches(value: unknown, expected: object) {
  const data = asRecord(value)
  return data && Object.entries(expected).every(([key, v]) => data[key] === v)
}

function sameReferences(refs: unknown, body: Request) {
  return (
    Array.isArray(refs) &&
    refs.length === body.references.length &&
    body.references.every((r, i) => matches(refs[i], r))
  )
}

function single(value: unknown) {
  if (Array.isArray(value) && value.length === 1) return asRecord(value[0])
  return null
}

function outputOf(payload: Record<string, unknown>) {
  const generation = asRecord(payload.generation)
  const item = single(payload.registered)
  const version = asRecord(item?.version)
  const assetId = field(item?.assetId)
  const versionId = field(version?.versionId)
  if (
    generation?.kind !== 'workflow' ||
    !assetId ||
    !versionId ||
    !version ||
    !validArtifact(single(generation.artifacts), version)
  )
    throw new Error('工作流产物与项目归档不一致，请核对原单')
  return { assetId, versionId }
}

function validArtifact(artifact: unknown, version: Record<string, unknown>) {
  return (
    field(version.sha256) &&
    field(version.contentType) &&
    typeof version.byteSize === 'number' &&
    matches(artifact, {
      platformVersionId: version.versionId,
      digest: version.sha256,
      mediaType: version.contentType,
      byteSize: version.byteSize,
    })
  )
}

export async function runNodeWorkflow(ctx: Context) {
  const { canvas, node } = await current(ctx)
  const ref = asRecord(node.metadata.workflowRef)
  if (!ref || ref.projectId !== ctx.projectId) throw new Error('请先为当前项目保存绑定')
  const selected = await authorized(ctx, ref)
  const body = await prepare(ctx, canvas, node, selected)
  if (ref.requestKey !== body.idempotencyKey) throw new Error('来源节点或输入已变化，请核对后重新保存绑定')
  const { id, previous, payload } = await execute(ctx, body, node)
  const invocation = receipt(payload, body, id)
  const result = {
    requestKey: body.idempotencyKey,
    sourceNodeId: node.id,
    projectId: ctx.projectId,
    ...body.workflow,
    invocationId: invocation.invocationId,
    status: invocation.status,
    ...(invocation.status === 'succeeded' ? outputOf(payload) : {}),
  }
  if (!id || previous?.status !== result.status || previous?.versionId !== result.versionId)
    await write(ctx, canvas, { ...node, metadata: { ...node.metadata, workflowResult: result } })
  return result
}

async function execute(ctx: Context, body: Request, node: CanvasNode) {
  const path = imageCreationProjectBase(ctx.workspaceId, ctx.projectId) + '/models/generate'
  const previous = asRecord(node.metadata.workflowResult)
  const id = previous?.requestKey === body.idempotencyKey ? field(previous.invocationId) : ''
  if (!id) {
    validatePlan(await request(path + '/preflight', body), body)
    await current(ctx)
  }
  const payload = id
    ? await request(path + '/' + encodeURIComponent(id) + '?kind=workflow&count=1')
    : await request(path, body)
  return { id, previous, payload }
}

function receipt(payload: Record<string, unknown>, body: Request, id: string) {
  const invocation = parseModelInvocation(payload.invocation)
  if (
    !invocation ||
    (id && id !== invocation.invocationId) ||
    invocation.profileKey !== body.profileKey ||
    invocation.purpose !== body.purpose ||
    invocation.modelId !== body.expectedModel.modelId ||
    invocation.configVersion !== body.expectedModel.configVersion ||
    !matches(invocation.parameters, body.parameters)
  )
    throw new Error('工作流回执不匹配，请核对原单')
  return invocation
}
