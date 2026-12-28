import { projectOf, capturePosition, directorNodeOf } from './document.ts'
import { type LabDocument, type LabNode } from './model.ts'
import type { Movie } from './movie.ts'
import { panoramaDigest } from './panorama-source.ts'
import { snapshotSourceAssets } from './project.ts'

function inline(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const file = new FileReader()
    file.onload = () =>
      typeof file.result === 'string' ? resolve(file.result) : reject(new Error('读取视频失败'))
    file.onerror = () => reject(new Error('读取视频失败'))
    file.readAsDataURL(blob)
  })
}
async function movieNode(doc: LabDocument, source: LabNode, m: Movie, storageKey: string): Promise<LabNode> {
  const { project, id, blob, width, height, count, fps } = m
  const camera = project.cameras.find((c) => c.id === project.activeCameraId)
  if (!camera) throw new Error('找不到导出机位')
  const bytes = blob.size
  const sha256 = await panoramaDigest(new Uint8Array(await blob.arrayBuffer()))
  return {
    type: 'video',
    id,
    title: camera.name + '-分镜-v' + project.revision + '.mp4',
    width: 340,
    height: Math.min(430, Math.round((340 * height) / width) + 56),
    position: capturePosition(doc, source),
    ports: [
      { id: 'in', direction: 'input', mediaType: 'video' },
      { id: 'out', direction: 'output', mediaType: 'video' },
    ],
    metadata: {
      status: 'success',
      storageKey,
      mimeType: 'video/mp4',
      bytes,
      sha256,
      dataUrl: await inline(blob),
      derivedKind: 'director-movie',
      sourceNodeId: source.id,
      sourceDirectorRevision: project.revision,
      sourceDirectorSchema: project.schema,
      cameraId: camera.id,
      sourceCamera: { ...camera },
      sourceAssets: snapshotSourceAssets(project).map((a) => ({ ...a })),
      naturalWidth: width,
      naturalHeight: height,
      fps,
      frameCount: count,
      durationMs: Math.round((count * 1000) / fps),
    },
  }
}
export async function appendMovie(doc: LabDocument, m: Movie) {
  if (!m.blob.size || !m.count) throw new Error('视频为空，未写回')
  const source = directorNodeOf(doc)
  if (JSON.stringify(projectOf(doc)) !== JSON.stringify(m.project)) throw new Error('工程已变化，请重新导出')
  const port = source.ports.find((p) => p.direction === 'output' && ['any', 'video'].includes(p.mediaType))
  if (!port) throw new Error('没有可连接视频的输出端口')
  const storageKey = 'director:' + m.id
  const node = await movieNode(doc, source, m, storageKey)
  const media = {
    storageKey,
    mimeType: 'video/mp4',
    path: 'director/movies/' + m.id + '.mp4',
    bytes: m.blob.size,
    sha256: String(node.metadata.sha256),
  }
  const edge = {
    id: 'edge-' + m.id,
    fromNodeId: source.id,
    fromPortId: port.id,
    toNodeId: m.id,
    toPortId: 'in',
  }
  const next = {
    ...doc,
    nodes: [...doc.nodes, node],
    media: [...doc.media, media],
    edges: [...doc.edges, edge],
  }
  if (new Blob([JSON.stringify(next)]).size > 4 * 1024 * 1024 - 65536)
    throw new Error('超过画布回读容量，请下载保存或缩短分镜')
  return next
}
