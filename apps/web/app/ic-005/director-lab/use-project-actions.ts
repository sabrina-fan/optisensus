'use client'

import { applyDirectorProject, projectOf } from './document.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import {
  mutateProject,
  selectAllCameras,
  setCameraSelected,
  addCamera,
  addCharacter,
  selectCamera,
  updateCamera,
  type CameraPatch,
} from './project.ts'
import { editObject, type ObjectEdit } from './edit-object.ts'
import { errorMessage } from './capture.ts'
import {
  decodePanorama,
  panoramaBytes,
  panoramaDigest,
  type PanoramaSourceContext,
} from './panorama-source.ts'
import { addPrimitive, type Shape } from './primitives.ts'
import { duplicateObject } from './object-actions.ts'
import { useState, useRef, type MutableRefObject } from 'react'

type Options = {
  documentRef: MutableRefObject<LabDocument>
  commitDocument: (next: LabDocument) => void
  setActionError: (message: string | null) => void
  sourceContext?: PanoramaSourceContext | undefined
}

export type ProjectActions = {
  selectedObject: string
  selectObject: (id: string) => void
  addShape: (shape: Shape) => void
  duplicate: (id: string) => void
  updateScene: (patch: Partial<Pick<DirectorProject['scene'], 'backgroundColor' | 'showGrid'>>) => void
  selectPanorama: (sourceNodeId: string) => Promise<void>
  importPanorama: (file: File) => Promise<void>
  removePanorama: () => void
  updatePanorama: (
    patch: Partial<Pick<NonNullable<DirectorProject['scene']['panorama']>, 'yaw' | 'radius'>>,
  ) => void
  editObject: (id: string, patch: ObjectEdit) => void
  addCharacter: () => void
  selectAll: (selected: boolean) => void
  toggleCamera: (id: string, selected: boolean) => void
  addCamera: () => void
  selectCamera: (cameraId: string) => void
  updateCamera: (cameraId: string, patch: CameraPatch) => void
}

async function readPanoramaFile(file: File): Promise<{
  bytes: Uint8Array<ArrayBuffer>
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  sha256: string
  dataUrl: string
}> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw new Error('全景背景仅支持 JPG、PNG 或 WebP')
  if (!file.size || file.size > 512 * 1024) throw new Error('全景背景须在 512 KB 内')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mimeType = file.type as 'image/png' | 'image/jpeg' | 'image/webp'
  await decodePanorama(bytes, mimeType)
  const sha256 = await panoramaDigest(bytes)
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') reject(new Error('全景图读取失败，请重试'))
      else resolve(reader.result)
    }
    reader.onerror = () => reject(new Error('全景图读取失败，请重试'))
    reader.readAsDataURL(file)
  })
  return { bytes, mimeType, sha256, dataUrl }
}

function withImportedPanorama(
  prior: LabDocument,
  name: string,
  source: Awaited<ReturnType<typeof readPanoramaFile>>,
): LabDocument {
  const id = 'panorama-' + crypto.randomUUID()
  const director = prior.nodes.find((node) => node.id === (prior.directorId ?? 'director-1'))
  if (!director) throw new Error('未找到导演台节点')
  const input = director.ports.find(
    (port) => port.direction === 'input' && ['any', 'image'].includes(port.mediaType),
  )
  const inputId = input?.id ?? 'panorama-in-' + crypto.randomUUID()
  const nodes = input
    ? prior.nodes
    : prior.nodes.map((n) =>
        n === director
          ? { ...n, ports: [...n.ports, { id: inputId, direction: 'input', mediaType: 'image' }] }
          : n,
      )
  const node = {
    id,
    type: 'panorama',
    title: name,
    position: { x: Math.max(0, director.position.x - 360), y: director.position.y },
    width: 288,
    height: 232,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: {
      status: 'success',
      dataUrl: source.dataUrl,
      mimeType: source.mimeType,
      bytes: source.bytes.byteLength,
      sha256: source.sha256,
    },
  }
  const edge = {
    id: 'edge-' + crypto.randomUUID(),
    fromNodeId: id,
    fromPortId: 'out',
    toNodeId: prior.directorId ?? 'director-1',
    toPortId: inputId,
  }
  const withSource = { ...prior, nodes: [...nodes, node], edges: [...prior.edges, edge] }
  const next = mutateProject(projectOf(withSource), (draft) => {
    draft.scene.panorama = {
      sourceNodeId: id,
      sourceSha256: source.sha256,
      name,
      mimeType: source.mimeType,
      bytes: source.bytes.byteLength,
      yaw: 0,
      radius: 60,
    }
  })
  return applyDirectorProject(withSource, next)
}

type UpdateProject = (updater: (project: DirectorProject) => DirectorProject) => void

async function readConnected(doc: LabDocument, id: string, sourceContext?: PanoramaSourceContext) {
  const { bytes, mimeType, name, archived } = await panoramaBytes(doc, id, sourceContext)
  await decodePanorama(bytes, mimeType)
  const sha = await panoramaDigest(bytes)
  return (current: LabDocument) =>
    applyDirectorProject(
      current,
      mutateProject(projectOf(current), (draft) => {
        const old = draft.scene.panorama
        const same = old?.sourceNodeId === id && old.sourceSha256 === sha
        draft.scene.panorama = {
          sourceNodeId: id,
          name,
          mimeType,
          sourceSha256: sha,
          bytes: bytes.byteLength,
          ...(archived ? { archived: true as const } : {}),
          yaw: same ? old.yaw : 0,
          radius: same ? old.radius : 60,
        }
      }),
    )
}
function useSceneActions(options: Options, update: UpdateProject) {
  const { documentRef, commitDocument, setActionError, sourceContext } = options
  const selection = useRef(0)
  const run = async (read: (doc: LabDocument) => Promise<(doc: LabDocument) => LabDocument>) => {
    const request = ++selection.current
    const start = documentRef.current
    try {
      const apply = await read(start)
      if (request !== selection.current) return
      if (start !== documentRef.current) throw new Error('工程已变化，请重新选择全景图')
      commitDocument(apply(start))
      setActionError(null)
    } catch (error) {
      if (request === selection.current) setActionError(errorMessage(error))
    }
  }
  const updatePanorama = (
    patch: Partial<Pick<NonNullable<DirectorProject['scene']['panorama']>, 'yaw' | 'radius'>>,
  ) =>
    update((project) =>
      mutateProject(project, (draft) => {
        if (!draft.scene.panorama) return
        if (patch.yaw !== undefined)
          draft.scene.panorama.yaw = Math.round(Math.max(-180, Math.min(180, patch.yaw)) * 10) / 10
        if (patch.radius !== undefined)
          draft.scene.panorama.radius = Math.max(10, Math.min(300, patch.radius))
      }),
    )
  return {
    updateScene: (patch: Partial<Pick<DirectorProject['scene'], 'backgroundColor' | 'showGrid'>>) =>
      update((project) =>
        mutateProject(project, (draft) => {
          Object.assign(draft.scene, patch)
        }),
      ),
    updatePanorama,
    removePanorama: () => {
      ++selection.current
      update((project) =>
        mutateProject(project, (draft) => {
          delete draft.scene.panorama
        }),
      )
    },
    selectPanorama: (id: string) => run((doc) => readConnected(doc, id, sourceContext)),
    importPanorama: (file: File) =>
      run(async () => {
        const source = await readPanoramaFile(file)
        return (current) => withImportedPanorama(current, file.name, source)
      }),
  }
}

export function useProjectActions(options: Options): ProjectActions {
  const { documentRef, commitDocument, setActionError } = options
  const update = (updater: (project: DirectorProject) => DirectorProject): void => {
    try {
      const current = projectOf(documentRef.current)
      const next = updater(current)
      if (next !== current) commitDocument(applyDirectorProject(documentRef.current, next))
      setActionError(null)
    } catch (error) {
      setActionError(errorMessage(error))
    }
  }
  const [selectedObject, selectObject] = useState('')
  const scene = useSceneActions(options, update)
  return {
    ...scene,
    selectedObject,
    selectObject,
    addShape: (shape) =>
      update((project) => {
        const id = 'shape_' + crypto.randomUUID()
        const next = addPrimitive(project, shape, id)
        selectObject(id)
        return next
      }),
    duplicate: (source) =>
      update((project) => {
        const id = 'copy_' + crypto.randomUUID()
        const next = duplicateObject(project, source, id)
        selectObject(id)
        return next
      }),
    editObject: (id, patch) => update((project) => editObject(project, id, patch)),
    addCharacter: () => update((project) => addCharacter(project).project),
    selectAll: (selected) => update((p) => selectAllCameras(p, selected)),
    toggleCamera: (id, selected) => update((p) => setCameraSelected(p, id, selected)),
    addCamera: () => update((project) => addCamera(project).project),
    selectCamera: (cameraId) => update((project) => selectCamera(project, cameraId)),
    updateCamera: (cameraId, patch) => update((project) => updateCamera(project, cameraId, patch)),
  }
}
