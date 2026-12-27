import { turnId } from './turn-key.js'
import type { QueryAccess } from './generation-query-deps.js'
import { generationKind } from './generation-fields.js'
import type { CanvasNode } from '../canvas/index.js'
import { AccessError, isIdentifier } from '../access-policy.js'
import { isRecord } from '../mp-005-contract.js'
import type { AssistantScope } from './types.js'
import type { QueryDependencies } from './generation-query-deps.js'

async function projectAllowed(access: QueryAccess, scope: AssistantScope, projectId: string) {
  const owner = await access.workbench.authorizeProjectScope(
    { ...access.route, projectId, action: 'assistant.generation.read' },
    false,
  )
  return (
    owner.userId === scope.userId &&
    owner.ownerNamespace === scope.ownerNamespace &&
    owner.workspaceId === scope.workspaceId &&
    owner.workbench === scope.workbench &&
    owner.project.id === projectId
  )
}
function reference(node: CanvasNode) {
  const ref = node.metadata.assetReference
  if (isRecord(ref) && isIdentifier(ref.assetId) && isIdentifier(ref.versionId))
    return { assetId: ref.assetId, versionId: ref.versionId }
  return
}
async function registration(access: QueryAccess, scope: AssistantScope, node: CanvasNode, projectId: string) {
  const ref = reference(node)
  if (!ref) return
  const { workspaceId, ownerNamespace } = scope
  if (!(await projectAllowed(access, scope, projectId))) return
  const store = await access.assets.store()
  const asset = await store.assetById(ref.assetId, workspaceId, ownerNamespace)
  if (asset?.status !== 'active' || asset.projectId !== projectId || asset.purpose !== 'output') return
  const links = await store.versionLinksForAsset(asset.id, workspaceId, ownerNamespace)
  const link = links.find((v) => v.platformVersionId === ref.versionId)
  const kind = node.type === 'panorama' ? 'image' : node.type
  if (!link || !link.contentType.startsWith(kind + '/')) return
  return { link, assetReference: { assetId: asset.id, versionId: link.platformVersionId } }
}

// 旧图片编辑在客户端保存订单，业务登记只能证明项目版本，不能证明节点订单。
async function editedVersion(access: QueryAccess, scope: AssistantScope, node: CanvasNode) {
  const m = node.metadata
  const edit = m.imageEdit
  if (node.type !== 'image' || !isRecord(edit) || edit.taskId !== node.id || !isIdentifier(edit.projectId))
    return
  const record = await registration(access, scope, node, edit.projectId)
  if (
    !record ||
    record.link.sha256 !== m.sha256 ||
    record.link.byteSize !== m.bytes ||
    record.link.contentType !== m.mimeType
  )
    return
  return record.assetReference
}
type Sources = Pick<QueryDependencies, 'queryAccess' | 'assistants' | 'canvasId'>
function unsubmitted({ metadata: m }: CanvasNode) {
  return (
    m.status === 'idle' &&
    m.generationOutputIndex === 0 &&
    m.generationInvocationId === undefined &&
    m.taskId === undefined &&
    m.assetReference === undefined &&
    m.imageEdit === undefined
  )
}
function sameOutput(a: CanvasNode, b: CanvasNode | undefined, draft: boolean) {
  if (!b || a.type !== b.type) return false
  const left = a.metadata
  const right = b.metadata
  if (left.mediaTurnKey !== right.mediaTurnKey) return false
  if (draft) return unsubmitted(a) && unsubmitted(b)
  return (
    left.generationInvocationId === right.generationInvocationId &&
    left.generationOutputIndex === right.generationOutputIndex &&
    sameReference(a, b)
  )
}
function sameReference(a: CanvasNode, b: CanvasNode) {
  const l = reference(a)
  const r = reference(b)
  return !!l && !!r && l.assetId === r.assetId && l.versionId === r.versionId
}

async function applied(deps: Sources, scope: AssistantScope, node: CanvasNode) {
  const { mediaTurnKey } = node.metadata
  if (!isIdentifier(mediaTurnKey)) return
  const store = await deps.assistants.store()
  const key = { scope, canvasId: deps.canvasId }
  const receipt = await store.readTurn({ ...key, id: turnId(scope, deps.canvasId, mediaTurnKey) })
  if (!receipt) return
  const source = origin(receipt, node)
  if (!source) return
  const { grantId, changeId, tool } = source
  const grant = await store.getGrant({ ...key, grantId })
  if (grant?.status !== 'active' || !grant.allowedTools.includes(tool.name)) return
  const change = await store.getChange({ ...key, changeId })
  if (!validChange(change, grantId, tool, node)) return
  return { projectId: source.projectId, result: tool.result }
}
type Receipt = NonNullable<
  Awaited<ReturnType<import('../canvas-assistant-store/index.js').CanvasAssistantStore['readTurn']>>
>
function isRecordedGeneration(value: unknown) {
  return value === 'succeeded' || value === 'draft' || value === 'partial'
}
function origin(receipt: Receipt, node: CanvasNode) {
  const grantId = receipt.conversation.grantId
  const changeId = receipt.body.change?.id
  const tool = receipt.body.toolResults.at(-1)
  if (!grantId || !changeId || tool?.kind !== 'write') return
  if (!isRecordedGeneration(tool.result.status)) return
  if (generationKind(tool.name) !== (node.type === 'panorama' ? 'image' : node.type)) return
  const projectId = boundProject(receipt.conversation)
  if (projectId) return { grantId, changeId, tool, projectId }
  return
}
function boundProject(conversation: object) {
  const binding: unknown = Reflect.get(conversation, 'media')
  if (isRecord(binding) && isIdentifier(binding.projectId)) return binding.projectId
  return
}
function validChange(
  change: import('./types.js').AssistantChangeDetail,
  grantId: string,
  tool: Receipt['body']['toolResults'][number],
  node: CanvasNode,
) {
  if (change.status !== 'applied' || change.grantId !== grantId || !change.appliedVersion) return
  if (
    !change.operations.some(
      (op) => op.tool === tool.name && op.kind === 'write' && op.targetIds.includes(node.id),
    )
  )
    return
  if (
    !sameOutput(
      node,
      change.afterDocument.nodes.find((n) => n.id === node.id),
      tool.result.status === 'draft',
    )
  )
    return
  return true
}
async function receiptOutput(deps: Sources, scope: AssistantScope, node: CanvasNode) {
  const source = await applied(deps, scope, node)
  if (!source) return
  if (source.result.status === 'draft') {
    if (await projectAllowed(deps.queryAccess, scope, source.projectId)) return { status: 'idle' }
    return
  }
  const entry = artifactAt(source.result, node)
  if (!entry) return
  const { item, taskId } = entry
  const record = await registration(deps.queryAccess, scope, node, source.projectId)
  if (
    !record ||
    item.assetId !== record.assetReference.assetId ||
    item.versionId !== record.assetReference.versionId ||
    item.mediaType !== record.link.contentType
  )
    return
  return { taskId, status: 'succeeded', assetReference: record.assetReference }
}
export async function generationTask(deps: Sources, scope: AssistantScope, node: CanvasNode) {
  const m = node.metadata
  const base = { ok: true, nodeId: node.id, type: node.type }
  const unknown = { ...base, status: 'unknown' }
  try {
    if (m.mediaTurnKey !== undefined) {
      const output = await receiptOutput(deps, scope, node)
      return output ? { ...base, ...output } : unknown
    }
    const assetReference = await editedVersion(deps.queryAccess, scope, node)
    if (assetReference) return { ...unknown, assetReference }
  } catch (error) {
    if (error instanceof AccessError && [400, 403, 404].includes(error.status)) return unknown
    throw error
  }
  return m.generationInvocationId || m.imageEdit || m.taskId ? unknown : { ...base, status: 'idle' }
}

function successfulOrder(result: Record<string, unknown>, index: number) {
  const order: unknown = Array.isArray(result.orders) ? result.orders[index] : result
  if (isRecord(order) && order.status === 'succeeded') return order
  return
}
function artifactAt(result: Record<string, unknown>, node: CanvasNode) {
  const { artifacts } = result
  const index = node.metadata.generationOutputIndex
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return
  const order = successfulOrder(result, index)
  if (!order || !Array.isArray(artifacts)) return
  const { taskId } = order
  if (!isIdentifier(taskId) || taskId !== node.metadata.generationInvocationId) return
  const item: unknown = artifacts[index]
  if (!isRecord(item)) return
  return { item, taskId }
}
