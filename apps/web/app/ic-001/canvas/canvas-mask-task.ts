import type { CanvasNode, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { collectImageGeneration, submitImageGeneration } from '../../../lib/image-creation-client.ts'
import {
  verifyEditRetry,
  prepareImageEdit,
  editPrompt,
  type EditTarget,
  type ImageEdit,
} from '../../../lib/image-creation-edit.ts'
import { parseSnapshot } from '../../../lib/image-creation-stored-parse.ts'
import type { ImageCreationTask, ImageCreationRequest } from '../../../lib/image-creation-types.ts'
import { textOf } from '../../../lib/image-creation-parse.ts'

export function imageSource(node: CanvasNode) {
  const ref = asRecord(node.metadata.assetReference)
  const assetId = textOf(ref?.assetId)
  const versionId = textOf(ref?.versionId)
  return node.type === 'image' && assetId && versionId ? { assetId, versionId } : undefined
}

export function editTask(node: CanvasNode) {
  const record = asRecord(node.metadata.imageEdit)
  if (!record || record.taskId !== node.id) return undefined
  const snapshot = parseSnapshot(record.snapshot)
  const projectId = textOf(record.projectId)
  const idempotencyKey = textOf(record.idempotencyKey)
  if (
    !snapshot?.configVersion ||
    !projectId ||
    !idempotencyKey ||
    snapshot.count !== 1 ||
    snapshot.references.length !== 1
  )
    return undefined
  return { projectId, idempotencyKey, snapshot, taskId: node.id }
}
type Request = NonNullable<ReturnType<typeof editTask>>

async function save(
  workspaceId: string,
  canvas: CanvasProject,
  nodes: CanvasNode[],
  edges = canvas.document.edges,
) {
  const result = await saveCanvasDocument(workspaceId, canvas.id, canvas.version, {
    ...canvas.document,
    nodes,
    edges,
  })
  if (!result.ok) throw new Error(result.error.message + '，请刷新画布核对原单')
  return result.value
}

function childNode(source: CanvasNode, request: Request, title: string, prompt: string): CanvasNode {
  return {
    id: request.taskId,
    type: 'image',
    title,
    width: source.width,
    height: source.height,
    position: { x: source.position.x + source.width + 96, y: source.position.y },
    ports: [
      { id: 'in', direction: 'input', mediaType: 'image' },
      { id: 'out', direction: 'output', mediaType: 'image' },
    ],
    metadata: {
      status: 'loading',
      prompt,
      imageEdit: request,
      aspectRatio: request.snapshot.aspectRatio,
    },
  }
}

function newTask(projectId: string, snapshot: ImageCreationRequest): Request {
  return { projectId, snapshot, taskId: crypto.randomUUID(), idempotencyKey: 'idem_' + crypto.randomUUID() }
}

export async function beginEdit(
  canvas: CanvasProject,
  source: CanvasNode,
  target: EditTarget,
  edit: ImageEdit & { title: string },
  system: { value: string | undefined; verify: () => Promise<void> },
) {
  const port = source.ports.find(
    (p) => p.direction === 'output' && (p.mediaType === 'image' || p.mediaType === 'any'),
  )
  if (!port) throw new Error('原图缺少图片输出端口')
  await system.verify()
  const snapshot = await prepareImageEdit(target, edit, system.value)
  await system.verify()
  const task = newTask(target.projectId, snapshot)
  const child = childNode(source, task, edit.title, editPrompt(edit))
  const edge = {
    id: crypto.randomUUID(),
    fromNodeId: source.id,
    fromPortId: port.id,
    toNodeId: child.id,
    toPortId: 'in',
  }
  const saved = await save(
    target.workspaceId,
    canvas,
    [...canvas.document.nodes, child],
    [...canvas.document.edges, edge],
  )
  await finishEdit(target.workspaceId, saved, task)
}

async function collect(workspaceId: string, request: Request, invocationId: string, createdAt: string) {
  const task: ImageCreationTask = {
    ...request,
    id: request.taskId,
    status: 'pending',
    invocationId,
    createdAt,
    updatedAt: createdAt,
  }
  const result = await collectImageGeneration({ workspaceId, projectId: request.projectId, task })
  if (!result.ok) throw new Error(result.error.message)
  if (result.task.invocationId !== invocationId) throw new Error('查单结果不匹配，请重新查询')
  return result
}

function completedMetadata(task: ImageCreationTask) {
  const registered = task.registered?.[0]
  if (!registered)
    return { status: task.status === 'failed' ? 'error' : 'loading', errorDetails: task.error?.message ?? '' }
  return {
    status: 'success',
    assetReference: { assetId: registered.assetId, versionId: registered.versionId },
    mimeType: registered.contentType,
    bytes: registered.byteSize,
    sha256: registered.digest,
    model: task.invocation?.modelId,
    quality: task.snapshot.quality,
    resolution: task.snapshot.resolution,
  }
}

async function finishEdit(
  workspaceId: string,
  canvas: CanvasProject,
  request: Request,
  invocationId?: string,
) {
  const { task } = invocationId
    ? await collect(workspaceId, request, invocationId, canvas.createdAt)
    : await submitImageGeneration({ workspaceId, ...request })
  const nodes = canvas.document.nodes.map((node) =>
    node.id !== request.taskId
      ? node
      : {
          ...node,
          metadata: {
            ...node.metadata,
            ...completedMetadata(task),
            generationInvocationId: task.invocationId,
          },
        },
  )
  await save(workspaceId, canvas, nodes)
}

export async function resumeEdit(
  workspaceId: string,
  canvas: CanvasProject,
  node: CanvasNode,
  request: Request,
) {
  if (!node.metadata.generationInvocationId || node.metadata.status === 'error')
    await verifyEditRetry(workspaceId, request.projectId, request.snapshot, node.metadata.status !== 'error')
  if (node.metadata.status !== 'error') {
    await finishEdit(workspaceId, canvas, request, textOf(node.metadata.generationInvocationId))
    return
  }
  const retry = { ...request, idempotencyKey: 'idem_' + crypto.randomUUID() }
  const nodes = canvas.document.nodes.map((n) =>
    n.id !== node.id
      ? n
      : {
          ...n,
          metadata: {
            ...n.metadata,
            imageEdit: retry,
            status: 'loading',
            generationInvocationId: null,
            errorDetails: '',
          },
        },
  )
  const saved = await save(workspaceId, canvas, nodes)
  await finishEdit(workspaceId, saved, retry)
}
