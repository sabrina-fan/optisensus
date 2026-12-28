import type { CanvasDocument, CanvasNode } from './types.ts'
import { collectNodeRefs } from './resource-references.ts'
import { failDocument } from './validate.ts'

function directorAssets(node: CanvasNode) {
  const project = node.metadata.directorProject
  if (!project || typeof project !== 'object' || Array.isArray(project) || !Array.isArray(project.assets))
    return []
  return project.assets
}
function modelSources(nodes: CanvasNode[]) {
  const ids = new Set<string>()
  for (const node of nodes) {
    if (node.type !== 'director') continue
    for (const asset of directorAssets(node)) {
      if (!asset || typeof asset !== 'object' || Array.isArray(asset)) continue
      const source = asset.sourceRef
      if (typeof source === 'string' && source.startsWith('project-model:'))
        ids.add(source.slice('project-model:'.length))
    }
  }
  return ids
}

// A model copy belongs to the directors using it. Keep shared copies until the last instance disappears.
export function retainDirectorModels(before: CanvasDocument, doc: CanvasDocument) {
  const previous = modelSources(before.nodes)
  const retained = modelSources(doc.nodes)
  const removed = new Set<string>()
  const keys = new Set<string>()
  for (const node of doc.nodes) {
    if (node.type !== 'model' || retained.has(node.id)) continue
    if (!previous.has(node.id)) failDocument('模型副本必须关联导演台')
    removed.add(node.id)
    if (typeof node.metadata.storageKey === 'string') keys.add(node.metadata.storageKey)
  }
  const nodes = doc.nodes.filter((n) => !removed.has(n.id))
  for (const id of retained) {
    if (!nodes.some((n) => n.type === 'model' && n.id === id))
      failDocument('请在导演台移除模型实例后再删除副本')
  }
  for (const node of nodes) for (const key of collectNodeRefs(node).mediaKeys) keys.delete(key)
  const media = doc.media.filter((m) => !keys.has(m.storageKey))
  return { ...doc, nodes, media }
}
