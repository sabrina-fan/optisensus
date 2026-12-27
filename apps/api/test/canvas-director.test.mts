import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CanvasError,
  CanvasProjectStore,
  captureDirectorFrame,
  createEmptyCanvasDocument,
  deleteCanvasNodes,
  parseCanvasDirectorProject,
  parseCanvasDocument,
} from '../src/canvas/index.ts'
import type {
  CanvasDirectorCaptureInput,
  CanvasDirectorProject,
  CanvasDocument,
  CanvasErrorCode,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasScope,
} from '../src/canvas/index.ts'

function digest(digit: string): string {
  return digit.repeat(64)
}

function directorAssets(): CanvasDirectorProject['assets'] {
  return [
    {
      id: 'asset_mannequin',
      kind: 'character',
      name: '合成角色',
      version: 1,
      source: 'fixture',
      sourceRef: '/ic-005/fixtures/mannequin-synth.obj',
      storageKey: 'director:model:mannequin',
      mimeType: 'model/obj',
      bytes: 1024,
      sha256: digest('5'),
      color: '#4f8ef7',
    },
    {
      id: 'asset_prop',
      kind: 'model',
      name: '合成道具',
      version: 2,
      source: 'local',
      mimeType: 'model/obj',
      bytes: 2048,
    },
  ]
}

function directorObjects(): CanvasDirectorProject['objects'] {
  return [
    {
      id: 'char_1',
      assetId: 'asset_mannequin',
      name: '角色 1',
      visible: true,
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      color: '#4f8ef7',
    },
    {
      id: 'prop_1',
      assetId: 'asset_prop',
      name: '道具 1',
      visible: false,
      transform: { position: [1.5, 0, -0.5], rotation: [0, 30, 0], scale: [1, 1, 1] },
    },
  ]
}

function directorCameras(): CanvasDirectorProject['cameras'] {
  return [
    {
      id: 'cam_1',
      name: '机位 1',
      fov: 45,
      transform: { position: [0, 1.6, 5.5], rotation: [-5, 0, 0] },
      aspectRatio: '16:9',
    },
    {
      id: 'cam_2',
      name: '机位 2',
      fov: 50,
      transform: { position: [2.4, 1.7, 4.8], rotation: [-6, 24, 0] },
      aspectRatio: '4:3',
    },
    {
      id: 'cam_3',
      name: '机位 3',
      fov: 35,
      transform: { position: [-1.8, 2.1, 6.2], rotation: [-8, 16, 0] },
      aspectRatio: '16:9',
    },
  ]
}

function directorProject(): CanvasDirectorProject {
  return {
    schema: 'optisensus.director/1',
    version: 1,
    revision: 4,
    scene: { backgroundColor: '#101827', groundHeight: 0, showGrid: true },
    assets: directorAssets(),
    objects: directorObjects(),
    cameras: directorCameras(),
    activeCameraId: 'cam_3',
  }
}

function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function metadataProject(project: CanvasDirectorProject): CanvasJsonObject {
  return jsonClone(project) as unknown as CanvasJsonObject
}

const directorReference: CanvasJsonObject = {
  assetId: 'ast_synth_director',
  referenceId: 'ref_synth_director',
  versionLinkId: 'alv_synth_director',
}

function modelMedia(): CanvasMediaSummary {
  return {
    storageKey: 'director:model:mannequin',
    path: 'projects/prj/files/mannequin.obj',
    mimeType: 'model/obj',
    bytes: 1024,
    sha256: digest('5'),
  }
}

function baseDocument(): CanvasDocument {
  const doc = createEmptyCanvasDocument()
  doc.nodes.push({
    id: 'director-1',
    type: 'director',
    title: '三维导演台',
    position: { x: 120, y: 80 },
    width: 360,
    height: 240,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: {
      status: 'success',
      directorProject: metadataProject(directorProject()),
      assetReference: directorReference,
    },
  })
  doc.media.push(modelMedia())
  return doc
}

function shotMedia(nodeId = 'shot-1'): CanvasMediaSummary {
  return {
    storageKey: `director:shot:${nodeId}`,
    path: `projects/prj/files/${nodeId}.png`,
    mimeType: 'image/png',
    bytes: 2048,
    sha256: digest('6'),
  }
}

function captureInput(nodeId = 'shot-1', captureId = 'cap-1'): CanvasDirectorCaptureInput {
  return {
    sourceNodeId: 'director-1',
    nodeId,
    edgeId: `edge-${nodeId}`,
    title: `${nodeId}.png`,
    media: shotMedia(nodeId),
    capture: { captureId, projectRevision: 4, cameraId: 'cam_3', width: 1280, height: 720 },
  }
}

function expectError(run: () => unknown, code: CanvasErrorCode): void {
  assert.throws(run, (error: unknown) => error instanceof CanvasError && error.code === code)
}

test('导演台工程严格解析素材、对象、机位与引用，拒绝缺失媒体与非导演台节点', () => {
  const project = directorProject()
  assert.deepEqual(parseCanvasDirectorProject(project), project)
  const doc = parseCanvasDocument(baseDocument())
  assert.equal(doc.nodes.length, 1)

  const invalidProjects: ((input: CanvasDirectorProject) => unknown)[] = [
    (p) => ({ ...p, schema: 'optisensus.director/2' }),
    (p) => ({ ...p, version: 2 }),
    (p) => ({ ...p, revision: 0 }),
    (p) => ({ ...p, surprise: true }),
    (p) => ({ ...p, activeCameraId: 'cam_missing' }),
    (p) => ({ ...p, cameras: [p.cameras[0]!, p.cameras[0]!] }),
    (p) => ({ ...p, assets: [p.assets[0]!, p.assets[0]!] }),
    (p) => ({ ...p, cameras: [{ ...p.cameras[0]!, fov: 5 }] }),
    (p) => ({ ...p, cameras: [{ ...p.cameras[0]!, aspectRatio: '5:4' }] }),
    (p) => ({ ...p, cameras: [{ ...p.cameras[0]!, transform: { position: [0, 0], rotation: [0, 0, 0] } }] }),
    (p) => ({ ...p, objects: [{ ...p.objects[0]!, assetId: 'missing' }] }),
    (p) => ({ ...p, scene: { ...p.scene, backgroundColor: 'navy' } }),
    (p) => ({
      ...p,
      assets: [{ ...p.assets[0]!, storageKey: 'director:model:mannequin' }, { ...p.assets[0]! }],
    }),
    (p) => ({ ...p, cameras: [] }),
  ]
  for (const invalid of invalidProjects)
    expectError(() => parseCanvasDirectorProject(invalid(project)), 'INVALID_CANVAS_DOCUMENT')

  const missingMedia = baseDocument()
  missingMedia.media = []
  expectError(() => parseCanvasDocument(missingMedia), 'INVALID_CANVAS_DOCUMENT')

  const misplaced = baseDocument()
  misplaced.nodes.push({
    id: 'image-1',
    type: 'image',
    title: '合成图',
    position: { x: 600, y: 80 },
    width: 340,
    height: 160,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'image' },
      { id: 'out', direction: 'output', mediaType: 'image' },
    ],
    metadata: { status: 'success', directorProject: metadataProject(project) },
  })
  expectError(() => parseCanvasDocument(misplaced), 'INVALID_CANVAS_DOCUMENT')
})

test('导演台截图写回图片节点、连线与媒体并保留版本和素材血缘', () => {
  const doc = parseCanvasDocument(baseDocument())
  const result = captureDirectorFrame(doc, captureInput())
  assert.equal(doc.nodes.length, 1)
  assert.equal(doc.edges.length, 0)
  assert.equal(doc.media.length, 1)
  assert.equal(result.node.type, 'image')
  assert.equal(result.node.width, 340)
  assert.equal(result.node.height, 191)
  assert.deepEqual(result.node.position, { x: 576, y: 80 })
  assert.deepEqual(result.node.ports, [
    { id: 'in', direction: 'input', mediaType: 'image' },
    { id: 'out', direction: 'output', mediaType: 'image' },
  ])
  assert.deepEqual(result.edge, {
    id: 'edge-shot-1',
    fromNodeId: 'director-1',
    fromPortId: 'out',
    toNodeId: 'shot-1',
    toPortId: 'in',
  })
  assert.deepEqual(result.media, shotMedia())
  const metadata = result.node.metadata
  assert.equal(metadata.status, 'success')
  assert.equal(metadata.storageKey, 'director:shot:shot-1')
  assert.equal(metadata.mimeType, 'image/png')
  assert.equal(metadata.bytes, 2048)
  assert.equal(metadata.naturalWidth, 1280)
  assert.equal(metadata.naturalHeight, 720)
  assert.equal(metadata.derivedKind, 'director-capture')
  assert.equal(metadata.sourceNodeId, 'director-1')
  assert.equal(metadata.sourceDirectorSchema, 'optisensus.director/1')
  assert.equal(metadata.sourceDirectorVersion, 1)
  assert.equal(metadata.sourceDirectorRevision, 4)
  assert.equal(metadata.captureId, 'cap-1')
  assert.equal(metadata.cameraId, 'cam_3')
  assert.equal(metadata.cameraName, '机位 3')
  assert.equal(metadata.cameraIndex, 3)
  assert.equal(metadata.cameraAspectRatio, '16:9')
  assert.deepEqual(metadata.assetReference, directorReference)
  assert.deepEqual(metadata.sourceAssets, [
    {
      id: 'asset_mannequin',
      kind: 'character',
      name: '合成角色',
      version: 1,
      source: 'fixture',
      storageKey: 'director:model:mannequin',
      sha256: digest('5'),
    },
    { id: 'asset_prop', kind: 'model', name: '合成道具', version: 2, source: 'local' },
  ])
  assert.equal(result.document.nodes.length, 2)
  assert.equal(result.document.edges.length, 1)
  assert.equal(result.document.media.length, 2)
})

test('连续截图纵向排布，删除导演台节点后截图来源、媒体与引用仍受保护', () => {
  const first = captureDirectorFrame(baseDocument(), captureInput())
  const second = captureDirectorFrame(first.document, captureInput('shot-2', 'cap-2'))
  assert.deepEqual(second.node.position, { x: 576, y: 295 })
  const withoutDirector = deleteCanvasNodes(second.document, ['director-1'])
  assert.deepEqual(
    withoutDirector.document.nodes.map((node) => node.id),
    ['shot-1', 'shot-2'],
  )
  assert.deepEqual(withoutDirector.deletedEdgeIds, ['edge-shot-1', 'edge-shot-2'])
  assert.deepEqual(withoutDirector.deletedMediaKeys, [])
  assert.deepEqual(withoutDirector.protectedMediaKeys, ['director:model:mannequin'])
  assert.deepEqual(withoutDirector.protectedAssetReferences, ['ref_synth_director'])
  const cleared = deleteCanvasNodes(withoutDirector.document, ['shot-1', 'shot-2'])
  assert.deepEqual(cleared.document.nodes, [])
  assert.deepEqual(cleared.document.edges, [])
  assert.deepEqual(cleared.document.media, [])
  assert.deepEqual(cleared.releasedAssetReferences, ['ref_synth_director'])
})

test('导演台截图拒绝错误媒体、过期修订、未知机位和重复编号且不改原文档', () => {
  const doc = parseCanvasDocument(baseDocument())
  const cases: ((input: CanvasDirectorCaptureInput) => void)[] = [
    (input) => {
      input.media.mimeType = 'image/jpeg'
    },
    (input) => {
      input.media.bytes = 0
    },
    (input) => {
      input.capture.width = 0
    },
    (input) => {
      input.capture.height = 9000
    },
    (input) => {
      input.capture.projectRevision = 3
    },
    (input) => {
      input.capture.cameraId = 'cam_9'
    },
    (input) => {
      input.nodeId = 'director-1'
    },
    (input) => {
      input.media.storageKey = 'director:model:mannequin'
    },
  ]
  for (const mutate of cases) {
    const input = captureInput()
    mutate(input)
    expectError(() => captureDirectorFrame(doc, input), 'INVALID_CANVAS_DOCUMENT')
    assert.equal(doc.nodes.length, 1)
    assert.equal(doc.edges.length, 0)
    assert.equal(doc.media.length, 1)
  }

  const first = captureDirectorFrame(doc, captureInput())
  const duplicateCapture = captureInput('shot-2', 'cap-1')
  expectError(() => captureDirectorFrame(first.document, duplicateCapture), 'INVALID_CANVAS_DOCUMENT')
  const duplicateNode = captureInput('shot-2', 'cap-2')
  duplicateNode.nodeId = 'shot-1'
  expectError(() => captureDirectorFrame(first.document, duplicateNode), 'INVALID_CANVAS_DOCUMENT')
  const duplicateEdge = captureInput('shot-2', 'cap-3')
  duplicateEdge.edgeId = 'edge-shot-1'
  expectError(() => captureDirectorFrame(first.document, duplicateEdge), 'INVALID_CANVAS_DOCUMENT')
  const missingSource = captureInput('shot-2', 'cap-4')
  missingSource.sourceNodeId = 'director-9'
  expectError(() => captureDirectorFrame(first.document, missingSource), 'INVALID_CANVAS_DOCUMENT')

  const noProject = baseDocument()
  delete noProject.nodes[0]!.metadata.directorProject
  expectError(() => captureDirectorFrame(noProject, captureInput()), 'INVALID_CANVAS_DOCUMENT')
})

test('导演台工程与截图血缘随画布工程保存、重开、导出与导入保持版本', () => {
  const scope: CanvasScope = {
    workspaceId: 'ws_director',
    workbench: 'ic',
    ownerNamespace: `ns_${'f'.repeat(32)}`,
  }
  const store = new CanvasProjectStore({
    now: () => new Date(Date.UTC(2026, 11, 24, 0, 0, 0)).toISOString(),
    nextId: () => 'prj_director_1',
  })
  const captured = captureDirectorFrame(baseDocument(), captureInput())
  const created = store.create({ scope, name: '导演台画布', document: captured.document })
  assert.equal(created.version, 1)
  const reopened = store.open({ scope, projectId: created.id })
  assert.deepEqual(reopened.document, captured.document)
  const shot = reopened.document.nodes.find((node) => node.id === 'shot-1')
  assert.equal(shot?.metadata.sourceDirectorRevision, 4)
  assert.equal(shot?.metadata.cameraName, '机位 3')

  const exported = store.exportPackage({ scope })
  const importedStore = new CanvasProjectStore({
    now: () => new Date(Date.UTC(2026, 11, 24, 0, 0, 1)).toISOString(),
    nextId: () => 'prj_director_2',
  })
  const imported = importedStore.importPackage({
    scope: { ...scope, ownerNamespace: `ns_${'e'.repeat(32)}` },
    package: exported,
  })
  assert.equal(imported.length, 1)
  const importedDoc = imported[0]!.document
  assert.deepEqual(importedDoc.nodes, captured.document.nodes)
  assert.deepEqual(importedDoc.edges, captured.document.edges)
  assert.deepEqual(importedDoc.media, captured.document.media)
  assert.equal(importedDoc.autoTitlePending, false)
  assert.deepEqual(exported.projects[0]!.files, captured.document.media)
})

test('保存机位选择，拒绝重复或失效的机位，旧文档保持原样', () => {
  const project = directorProject()
  assert.deepEqual(parseCanvasDirectorProject(project), project)
  const selectedCameraIds = ['cam_1', 'cam_3']
  assert.deepEqual(
    parseCanvasDirectorProject({ ...project, selectedCameraIds }).selectedCameraIds,
    selectedCameraIds,
  )
  for (const ids of [['cam_2', 'cam_2'], ['missing']]) {
    expectError(
      () => parseCanvasDirectorProject({ ...project, selectedCameraIds: ids }),
      'INVALID_CANVAS_DOCUMENT',
    )
  }
})
