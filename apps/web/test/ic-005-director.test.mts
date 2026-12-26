import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  appendDirectorCapture,
  createInitialDocument,
  projectOf,
} from '../app/ic-005/director-lab/document.ts'
import { BROKEN_FIXTURE, MANNEQUIN_FIXTURE, PROP_FIXTURE } from '../app/ic-005/director-lab/fixtures.ts'
import { normalizeForKind, parseObj } from '../app/ic-005/director-lab/geometry.ts'
import { readCaptureLineage } from '../app/ic-005/director-lab/lineage.ts'
import {
  basisFromTransform,
  cameraBasis,
  projectPoint,
  projectSegment,
  overviewBasis,
  objectVertexToWorld,
} from '../app/ic-005/director-lab/math.ts'
import { renderScene } from '../app/ic-005/director-lab/renderer.ts'
import type { DirectorProject } from '../app/ic-005/director-lab/model.ts'
import { loadModelText } from '../app/ic-005/director-lab/model-loader.ts'
import {
  loadLabState,
  parseStoredLabState,
  saveLabState,
  serializeLabState,
} from '../app/ic-005/director-lab/persistence.ts'
import {
  addCamera,
  addCharacter,
  addFixtureModel,
  addLocalModel,
  cameraCapturePlan,
  defaultProject,
  selectCamera,
  snapshotSourceAssets,
  updateCamera,
} from '../app/ic-005/director-lab/project.ts'
import { parseDirectorProject, parseLabDocument } from '../app/ic-005/director-lab/validation.ts'

const fixtureText = (name: string): Promise<string> =>
  readFile(new URL(`../public/ic-005/fixtures/${name}`, import.meta.url), 'utf8')

test('合成模型样例可解析、归一化并拒绝损坏模型', async () => {
  const [mannequin, prop, broken] = await Promise.all([
    fixtureText('mannequin-synth.obj'),
    fixtureText('prop-synth.obj'),
    fixtureText('broken-synth.obj'),
  ])
  const character = parseObj(mannequin)
  assert.ok(character.vertices.length > 20)
  assert.ok(character.triangles.length > 10)
  const normalized = normalizeForKind(character, 'character')
  const ys = normalized.vertices.map((vertex) => vertex[1])
  assert.ok(Math.min(...ys) >= -1e-9)
  assert.ok(Math.abs(Math.max(...ys) - 1.8) < 1e-6)
  const loaded = await loadModelText(mannequin, 'character', {
    sha256: MANNEQUIN_FIXTURE.sha256,
    bytes: MANNEQUIN_FIXTURE.bytes,
  })
  assert.equal(loaded.sha256, MANNEQUIN_FIXTURE.sha256)
  assert.equal(loaded.bytes, MANNEQUIN_FIXTURE.bytes)
  const propMesh = normalizeForKind(parseObj(prop), 'model')
  const propYs = propMesh.vertices.map((vertex) => vertex[1])
  assert.ok(Math.abs(Math.max(...propYs) - 1.25) < 1e-6)
  assert.equal(prop, await fixtureText('prop-synth.obj'))
  assert.throws(() => parseObj(broken), /第 3 行/)
  await assert.rejects(loadModelText(prop, 'model', { sha256: '0'.repeat(64) }), /摘要与保存版本不一致/)
  await assert.rejects(loadModelText(prop, 'model', { bytes: 1 }), /字节数与保存版本不一致/)
  assert.throws(() => parseObj(broken), /OBJ/)
})

test('解析 OBJ 支持四边形扇形拆分与负索引并拒绝未知指令', () => {
  const mesh = parseObj('# quad\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvn 0 0 1\nf -4 -3 -2 -1\n')
  assert.equal(mesh.triangles.length, 2)
  assert.deepEqual(mesh.triangles[0], [0, 1, 2])
  assert.deepEqual(mesh.triangles[1], [0, 2, 3])
  assert.throws(() => parseObj('v 0 0 0\nf 1 2 3\n'), /超出顶点范围/)
  assert.throws(() => parseObj('v 0 0 0\nf 1 2\n'), /至少需要三个面顶点/)
  assert.throws(() => parseObj('v 0 0 0\nq 1\n'), /不支持的指令/)
})

test('相机投影、视线裁剪、对象旋转与概览机位数学自洽', () => {
  const project = defaultProject()
  const camera = project.cameras[0]!
  const basis = cameraBasis(camera)
  assert.ok(basis.forward[2] < 0)
  assert.ok(basis.forward[1] < 0)
  const front = projectPoint([0, 1.2, 0], basis, 1280, 720)
  assert.equal(front.visible, true)
  assert.ok(Math.abs(front.x - 640) < 60)
  const behind = projectPoint([0, 1.2, 10], basis, 1280, 720)
  assert.equal(behind.visible, false)
  assert.equal(projectSegment([0, 1, 6], [0, 1, 10], basis, 1280, 720), null)
  const clipped = projectSegment([0, 1, 10], [0, 1, -4], basis, 1280, 720)
  assert.ok(clipped)
  const rolled = basisFromTransform([0, 0, 0], [0, 0, 90], 45)
  assert.ok(Math.abs(rolled.right[0]) < 1e-6)
  assert.ok(Math.abs(rolled.right[1] + 1) < 1e-6)
  const object = project.objects[0]!
  const moved = objectVertexToWorld([1, 0, 0], object)
  assert.deepEqual(
    moved.map((value) => Math.round(value * 1000) / 1000),
    [1, 0, 0],
  )
  const overview = overviewBasis([0, 0, 0])
  assert.ok(overview.position[1] > 3)
  const center = projectPoint([0, 0, 0], overview, 960, 540)
  assert.ok(center.visible)
})

function dot(left: readonly number[], right: readonly number[]): number {
  return left[0]! * right[0]! + left[1]! * right[1]! + left[2]! * right[2]!
}

test('机位俯仰到垂直时偏航仍决定画面朝向，且不相对邻近俯仰翻转', () => {
  const before = basisFromTransform([0, 0, 0], [89, 90, 0], 50)
  const straightUp = basisFromTransform([0, 0, 0], [90, 90, 0], 50)
  const otherYaw = basisFromTransform([0, 0, 0], [90, 0, 0], 50)
  assert.ok(before.forward[1] > 0.9)
  assert.ok(straightUp.forward[1] > 0.9)
  assert.ok(otherYaw.forward[1] > 0.9)
  assert.ok(dot(before.right, straightUp.right) > 0.9)
  assert.ok(dot(before.up, straightUp.up) > 0.9)
  assert.ok(dot(straightUp.right, otherYaw.right) < 0.2)
})

type RecordedFill = { style: string; points: number[][] }

function recordingContext(): { ctx: CanvasRenderingContext2D; fills: RecordedFill[] } {
  const fills: RecordedFill[] = []
  let fillStyle = ''
  let points: number[][] = []
  const gradient = { addColorStop(): void {} }
  const ctx = {
    save(): void {},
    restore(): void {},
    beginPath(): void {
      points = []
    },
    moveTo(x: number, y: number): void {
      points.push([x, y])
    },
    lineTo(x: number, y: number): void {
      points.push([x, y])
    },
    closePath(): void {},
    fill(): void {
      fills.push({ style: fillStyle, points: points.map((point) => [...point]) })
    },
    stroke(): void {},
    fillRect(): void {},
    arc(): void {},
    fillText(): void {},
    setLineDash(): void {},
    createLinearGradient(): { addColorStop(): void } {
      return gradient
    },
    createRadialGradient(): { addColorStop(): void } {
      return gradient
    },
    set fillStyle(value: string) {
      fillStyle = value
    },
    get fillStyle(): string {
      return fillStyle
    },
    set strokeStyle(_value: string) {},
    get strokeStyle(): string {
      return ''
    },
    lineWidth: 1,
    lineJoin: 'miter',
    font: '',
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fills }
}

function renderProject(
  project: DirectorProject,
  mesh: { vertices: [number, number, number][]; triangles: [number, number, number][] },
): RecordedFill[] {
  const { ctx, fills } = recordingContext()
  const camera = project.cameras[0]!
  renderScene(ctx, {
    width: 640,
    height: 360,
    project,
    basis: cameraBasis(camera),
    meshes: new Map([[project.assets[0]!.id, mesh]]),
    guides: false,
    overview: false,
  })
  return fills
}

test('靠近机位时越过近裁切面的模型和地面阴影仍保留画面内的可见部分', () => {
  const project = defaultProject()
  project.scene.showGrid = false
  project.cameras[0] = {
    ...project.cameras[0]!,
    fov: 50,
    transform: { position: [0, 1, 2], rotation: [0, 0, 0] },
  }
  const mesh = {
    vertices: [
      [-0.3, 1, 0.5],
      [0.3, 1, 0.5],
      [0, 1.15, 2.4],
    ] as [number, number, number][],
    triangles: [[0, 1, 2]] as [number, number, number][],
  }
  const fills = renderProject(project, mesh)
  const front = projectPoint([-0.3, 1, 0.5], cameraBasis(project.cameras[0]!), 640, 360)
  const meshFills = fills.filter((fill) => fill.style.startsWith('rgb('))
  assert.equal(front.visible, true)
  assert.ok(meshFills.length > 0)
  assert.ok(
    meshFills.some((fill) =>
      fill.points.some((point) => Math.hypot(point[0]! - front.x, point[1]! - front.y) < 1.5),
    ),
  )

  const shadowProject = defaultProject()
  shadowProject.scene.showGrid = false
  shadowProject.cameras[0] = {
    ...shadowProject.cameras[0]!,
    fov: 50,
    transform: { position: [0, 0.2, 0.2], rotation: [0, 0, 0] },
  }
  const hidden = {
    vertices: [[0, -5, 0]] as [number, number, number][],
    triangles: [] as [number, number, number][],
  }
  const shadowFills = renderProject(shadowProject, hidden).filter((fill) => fill.style.startsWith('rgba('))
  assert.ok(shadowFills.length > 0)
  assert.ok(shadowFills.some((fill) => fill.points.length >= 3))
})

test('角色与模型加载保持不可变并记录摘要版本', () => {
  const initial = defaultProject()
  assert.equal(initial.revision, 1)
  const withCharacter = addCharacter(initial)
  assert.equal(initial.objects.length, 1)
  assert.equal(withCharacter.project.revision, 2)
  assert.equal(withCharacter.object.id, 'char_2')
  assert.equal(withCharacter.project.assets.length, 1)
  assert.equal(withCharacter.project.objects[1]!.transform.position[0], 0.95)
  const withProp = addFixtureModel(withCharacter.project, PROP_FIXTURE)
  assert.equal(withProp.project.revision, 3)
  assert.equal(withProp.asset.id, 'asset_prop')
  assert.equal(withProp.object.id, 'model_1')
  const withLocal = addLocalModel(withProp.project, {
    fileName: '  my model!.obj ',
    bytes: 2048,
    sha256: 'a'.repeat(64),
  })
  assert.equal(withLocal.asset.source, 'local')
  assert.equal(withLocal.asset.version, 1)
  assert.equal(withLocal.asset.name, 'my_model_.obj')
  assert.equal(withLocal.asset.sha256, 'a'.repeat(64))
  assert.throws(
    () => addLocalModel(withProp.project, { fileName: 'x.obj', bytes: 0, sha256: 'a'.repeat(64) }),
    /为空/,
  )
  const sources = snapshotSourceAssets(withLocal.project)
  assert.equal(sources.length, 3)
  assert.ok(sources.some((asset) => asset.source === 'local' && asset.storageKey === undefined))
})

test('机位新增、选择、镜头调整与截图规格拒绝非法输入', () => {
  const initial = defaultProject()
  const cam = addCamera(initial)
  assert.equal(cam.camera.id, 'cam_2')
  assert.equal(cam.project.activeCameraId, 'cam_2')
  assert.ok(cam.camera.transform.position[0] > 0)
  const selected = selectCamera(cam.project, 'cam_1')
  assert.equal(selected.activeCameraId, 'cam_1')
  assert.equal(selectCamera(selected, 'cam_1'), selected)
  const adjusted = updateCamera(selected, 'cam_1', {
    position: [1, 2, 3],
    rotation: [0, 15, 0],
    fov: 50,
    aspectRatio: '4:3',
  })
  assert.equal(adjusted.revision, selected.revision + 1)
  assert.equal(adjusted.cameras[0]!.fov, 50)
  assert.equal(adjusted.cameras[0]!.aspectRatio, '4:3')
  assert.equal(updateCamera(adjusted, 'cam_1', { fov: 50 }), adjusted)
  assert.throws(() => updateCamera(adjusted, 'cam_1', { fov: 130 }), /10 到 120/)
  assert.throws(() => updateCamera(adjusted, 'cam_1', { position: [0, Number.NaN, 0] }), /有限/)
  assert.throws(() => updateCamera(adjusted, 'missing', { fov: 40 }), /不存在/)
  assert.equal(cameraCapturePlan(adjusted, 'cam_1').width, 1280)
  assert.equal(cameraCapturePlan(adjusted, 'cam_1').height, 960)
  assert.equal(cameraCapturePlan(adjusted, 'cam_1').filename, '机位 1-截图.png')
  const updatedAuto = updateCamera(adjusted, 'cam_1', { aspectRatio: 'auto' })
  const autoPlan = cameraCapturePlan(updatedAuto, 'cam_1', 2)
  assert.deepEqual([autoPlan.width, autoPlan.height], [1280, 640])
  const square = updateCamera(updatedAuto, 'cam_1', { aspectRatio: '1:1' })
  assert.deepEqual(
    [cameraCapturePlan(square, 'cam_1').width, cameraCapturePlan(square, 'cam_1').height],
    [1024, 1024],
  )
})

test('截图写回追加图片节点、连线与媒体并校验修订号', () => {
  const initial = createInitialDocument()
  const first = addCharacter(projectOf(initial))
  const document = {
    ...initial,
    nodes: initial.nodes.map((node) =>
      node.id === 'director-1'
        ? { ...node, metadata: { ...node.metadata, directorProject: first.project } }
        : node,
    ),
  }
  const input = {
    project: first.project,
    cameraId: 'cam_1',
    width: 1280,
    height: 720,
    dataUrl: `data:image/png;base64,${'A'.repeat(64)}`,
    bytes: 128,
    sha256: 'b'.repeat(64),
  }
  const written = appendDirectorCapture(document, input)
  assert.equal(written.node.id, 'director-shot-1')
  assert.equal(written.node.type, 'image')
  assert.equal(written.node.title, '机位 1-截图.png')
  assert.equal(written.edge.fromNodeId, 'director-1')
  assert.equal(written.edge.toNodeId, 'director-shot-1')
  assert.equal(written.media.path, 'director/shots/director-shot-1.png')
  assert.equal(written.media.sha256, 'b'.repeat(64))
  assert.equal(written.document.nodes.length, 2)
  const parsed = parseLabDocument(written.document)
  assert.equal(parsed.edges.length, 1)
  const lineage = readCaptureLineage(written.node)
  assert.ok(lineage)
  assert.equal(lineage.sourceNodeId, 'director-1')
  assert.equal(lineage.directorRevision, first.project.revision)
  assert.equal(lineage.cameraName, '机位 1')
  assert.match(lineage.summary, /来源:director-1/)
  assert.match(lineage.summary, /素材 合成角色 v1/)
  assert.match(lineage.summary, /ref:ref_synth_director/)
  const second = appendDirectorCapture(written.document, input)
  assert.equal(second.node.id, 'director-shot-2')
  assert.ok(second.node.position.y > written.node.position.y)
  assert.throws(() => appendDirectorCapture(written.document, { ...input, cameraId: 'cam_9' }), /机位不存在/)
  assert.throws(() => appendDirectorCapture(written.document, { ...input, sha256: 'xyz' }), /摘要无效/)
  assert.throws(
    () => appendDirectorCapture(written.document, { ...input, dataUrl: 'data:text/plain;base64,AAAA' }),
    /不是有效的 PNG/,
  )
  assert.throws(
    () => appendDirectorCapture(written.document, { ...input, project: { ...input.project, revision: 99 } }),
    /修订号不一致/,
  )
})

test('持久化恢复、损坏提示与严格校验导演台文档', () => {
  const initial = createInitialDocument()
  const raw = serializeLabState(initial)
  const parsed = parseStoredLabState(JSON.parse(raw))
  assert.ok(parsed)
  assert.equal(parsed.document.nodes[0]!.id, 'director-1')
  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value)
    },
  }
  assert.deepEqual(saveLabState(storage, initial), { ok: true })
  const loaded = loadLabState(storage)
  assert.equal(loaded.restored, true)
  assert.equal(loaded.warning, undefined)
  assert.equal(projectOf(loaded.document).revision, 1)
  assert.equal(loadLabState(null).restored, false)
  assert.match(loadLabState({ getItem: () => '{bad' }).warning ?? '', /损坏/)
  const invalidProject = { ...defaultProject(), revision: 0 }
  assert.throws(() => parseDirectorProject(invalidProject), /修订号/)
  const brokenDoc = createInitialDocument()
  brokenDoc.nodes[0]!.metadata.directorProject = { ...defaultProject(), activeCameraId: 'cam_9' }
  assert.throws(() => parseLabDocument(brokenDoc), /当前机位|活动机位|机位/)
  const strayDoc = createInitialDocument()
  strayDoc.nodes.push({
    id: 'video-1',
    type: 'video',
    title: '非法携带',
    position: { x: 0, y: 0 },
    width: 10,
    height: 10,
    ports: [],
    metadata: { directorProject: defaultProject() },
  })
  assert.throws(() => parseLabDocument(strayDoc), /非导演台节点/)
  assert.match(BROKEN_FIXTURE.path, /broken-synth\.obj$/)
})
