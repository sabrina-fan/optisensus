import { saveModelBundle } from './director-model-client.ts'
export { readModel, loadProjectModel } from './director-model-client.ts'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import { drawModels } from './draw-models.ts'
import { cameraBasis } from './math.ts'
import type { Mesh } from './geometry.ts'
import type { DirectorAsset, LabDocument } from './model.ts'
import type { ModelFile } from './model-scene.ts'
import { addLocalModel, defaultProject } from './project.ts'
import { applyDirectorProject, projectOf } from './document.ts'

export const modelInputs = new WeakMap<Mesh, ModelFile[]>()

// Only the validated local mesh is rendered. The current shot may contain private actors and backgrounds.
function thumbnail(mesh: Mesh, asset: DirectorAsset) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 72
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#233249'
  ctx.fillRect(0, 0, 72, 72)
  const project = defaultProject()
  project.objects[0]!.assetId = asset.id
  project.assets = [asset]
  const camera = project.cameras[0]!
  camera.transform.position = [0, 0.88, 2.5]
  drawModels(ctx, {
    width: 72,
    height: 72,
    project,
    basis: cameraBasis(camera),
    meshes: new Map([[asset.id, mesh]]),
    guides: false,
    overview: false,
  })
  return canvas.toDataURL('image/jpeg', 0.6)
}

export async function saveModel(base: string, asset: DirectorAsset, mesh: Mesh) {
  const inputs = modelInputs.get(mesh)
  if (!inputs || asset.kind !== 'model' || asset.source !== 'local' || asset.sourceRef)
    throw new Error('只能保存本人导入的模型')
  const main = inputs.find((f) => /\.(obj|fbx)$/iu.test(f.name))!
  const parts = [main, ...inputs.filter((f) => f !== main)]
  const bytes = new Uint8Array(asset.bytes!)
  let offset = 0
  const files = parts.map((f) => {
    bytes.set(f.bytes, offset)
    offset += f.bytes.length
    return [f.name, f.bytes.length]
  })
  const metadata = { files, digest: asset.sha256, thumbnail: thumbnail(mesh, asset) }
  return saveModelBundle(base, asset.name, bytes, metadata)
}

export function attachModel(doc: LabDocument, entry: PersonalAssetEntryView) {
  const project = projectOf(doc)
  const files = entry.metadata?.files
  const sha256 = entry.metadata?.digest
  if (!Array.isArray(files) || !entry.file || typeof sha256 !== 'string') throw new Error('模型文件信息缺失')
  if (project.assets.some((a) => a.sha256 === sha256 && a.sourceRef?.startsWith('project-model:')))
    throw new Error('该模型已在工程中，可复制已有实例')
  const nodeId = 'model-' + crypto.randomUUID()
  const main: unknown = files[0]
  if (!Array.isArray(main) || typeof main[0] !== 'string') throw new Error('模型文件名异常')
  const added = addLocalModel(project, { fileName: main[0], bytes: entry.file.byteSize, sha256 })
  added.asset.sourceRef = 'project-model:' + nodeId
  added.object.name = entry.title
  const next = applyDirectorProject(doc, added.project)
  const director = next.nodes.find((n) => n.id === doc.directorId)!
  director.metadata['files:' + nodeId] = files
  next.nodes.push({
    id: nodeId,
    type: 'model',
    title: entry.title,
    position: { x: director.position.x - 320, y: director.position.y + project.assets.length * 170 },
    width: 260,
    height: 150,
    ports: [],
    metadata: {},
  })
  return { next, declaration: { nodeId, entryId: entry.id, requestId: crypto.randomUUID() } }
}
