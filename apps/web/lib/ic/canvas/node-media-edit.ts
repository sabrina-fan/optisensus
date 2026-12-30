import type { CanvasProject } from '../../canvas-archive-types.ts'
import { asRecord, canvasArchiveBase, parseCanvas, requestJson } from '../../canvas-archive-wire.ts'
import { uploadAssetMedia } from '../../remake-upload.ts'

type Input = {
  workspaceId: string
  projectId: string
  canvas: CanvasProject
  nodeId: string
  source: File | { assetId: string; versionId: string }
}

export async function replaceNodeMedia({ workspaceId, projectId, canvas, nodeId, source }: Input) {
  const kind = canvas.document.nodes.find((n) => n.id === nodeId)?.type
  if (!mediaKind(kind)) throw Error('请选择图片、音频或视频节点')
  if (source instanceof File) {
    if (!source.type.startsWith(kind + '/')) throw Error('素材类型与节点不兼容，原连线已保留')
    const uploaded = await uploadAssetMedia(workspaceId, projectId, source, kind)
    if (!uploaded.ok) throw Error(uploaded.error.message)
    source = uploaded.value
  }
  const { assetId, versionId } = source
  const url = canvasArchiveBase(workspaceId) + '/canvases/' + encodeURIComponent(canvas.id) + '/node-media'
  const reply = await requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId, nodeId, expectedVersion: canvas.version, assetId, versionId }),
  })
  if (!reply.ok) throw Error(reply.error.message)
  const saved = parseCanvas(reply.payload.canvas)
  if (
    reply.payload.status !== 'ok' ||
    !matchesCanvas(canvas, saved) ||
    !matchesNode(saved, nodeId, kind, assetId, versionId)
  )
    throw Error('替换回执不匹配，请重新打开画布核对版本')
  return saved
}

function matchesCanvas(canvas: CanvasProject, saved: ReturnType<typeof parseCanvas>): saved is CanvasProject {
  return (
    !!saved && saved.id === canvas.id && saved.status === 'active' && saved.version === canvas.version + 1
  )
}
function matchesNode(saved: CanvasProject, nodeId: string, kind: string, assetId: string, versionId: string) {
  const target = saved.document.nodes.find((n) => n.id === nodeId)
  const ref = asRecord(target?.metadata.assetReference)
  return (
    target?.type === kind &&
    ref?.assetId === assetId &&
    ref.versionId === versionId &&
    !!ref.referenceId &&
    !!ref.versionLinkId
  )
}
function mediaKind(kind: unknown): kind is 'audio' | 'image' | 'video' {
  return kind === 'audio' || kind === 'image' || kind === 'video'
}
