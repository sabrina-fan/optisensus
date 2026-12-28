import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { isMesh } from '../app/ic-005/director-lab/model-scene.ts'
import { MeshPhongMaterial } from 'three'
import { loadModelFiles } from '../app/ic-005/director-lab/model-loader.ts'
import {
  addCamera,
  addLocalModel,
  defaultProject,
  selectAllCameras,
  selectedCameraIds,
  setCameraSelected,
} from '../app/ic-005/director-lab/project.ts'

const fixture = (name: string): Promise<Buffer> =>
  readFile(new URL(`../public/ic-005/fixtures/${name}`, import.meta.url))

function panel(loaded: Awaited<ReturnType<typeof loadModelFiles>>) {
  const part = loaded.mesh.scene.getObjectByProperty('isMesh', true)
  assert.ok(part && isMesh(part))
  const mesh = part
  assert.ok(mesh.material instanceof MeshPhongMaterial)
  assert.deepEqual(Array.from(mesh.geometry.getAttribute('normal').array).slice(0, 3), [0, 0, 1])
  assert.deepEqual(Array.from(mesh.geometry.getAttribute('uv').array).slice(0, 6), [0, 0, 1, 0, 1, 1])
  assert.equal(mesh.material.name, 'Paint')
  assert.equal(mesh.material.map?.userData.url, 'synth-checker.png')
}
test('OBJ 可组合材质库与纹理且拒绝缺失依赖', async () => {
  const obj = await fixture('textured-synth.obj')
  const mtl = await fixture('textured-synth.mtl')
  const texture = await fixture('synth-checker.png')
  const loaded = await loadModelFiles(
    [
      { name: 'textured-synth.obj', bytes: new Uint8Array(obj) },
      { name: 'textured-synth.mtl', bytes: new Uint8Array(mtl) },
      { name: 'synth-checker.png', bytes: new Uint8Array(texture) },
    ],
    'model',
  )
  assert.equal(loaded.stats.materials, 1)
  assert.equal(loaded.stats.textures, 1)
  panel(loaded)
  await assert.rejects(
    loadModelFiles([{ name: 'textured-synth.obj', bytes: new Uint8Array(obj) }], 'model'),
    /缺少材质库/,
  )
  await assert.rejects(
    loadModelFiles(
      [
        { name: 'textured-synth.obj', bytes: new Uint8Array(obj) },
        { name: 'textured-synth.mtl', bytes: new Uint8Array(mtl) },
      ],
      'model',
    ),
    /缺少纹理/,
  )
})

test('FBX 加载真实几何并保留材质与显式纹理', async () => {
  const fbx = await fixture('character-synth.fbx')
  const texture = await fixture('synth-checker.png')
  const loaded = await loadModelFiles(
    [
      { name: 'character-synth.fbx', bytes: new Uint8Array(fbx) },
      { name: 'synth-checker.png', bytes: new Uint8Array(texture) },
    ],
    'character',
  )
  assert.equal(loaded.stats.vertices, 6)
  assert.equal(loaded.stats.triangles, 2)
  assert.equal(loaded.stats.normals, loaded.stats.vertices)
  assert.equal(loaded.stats.uvs, loaded.stats.vertices)
  assert.equal(loaded.stats.textures, 1)
  panel(loaded)
})

test('FBX 与 GLB 加载保持字节数和摘要版本校验', async () => {
  const fbx = await fixture('character-synth.fbx')
  const files = [{ name: 'character-synth.fbx', bytes: new Uint8Array(fbx) }]
  await assert.rejects(loadModelFiles(files, 'character', { sha256: '0'.repeat(64) }), /摘要与保存版本不一致/)
  await assert.rejects(loadModelFiles(files, 'character', { bytes: 1 }), /字节数与保存版本不一致/)
  await assert.rejects(
    loadModelFiles([{ name: 'oversize.fbx', bytes: new Uint8Array(512 * 1024 + 1) }], 'character'),
    /超过 512 KB 上限/,
  )
})

test('内置角色固定 UE 骨骼版本且无归档媒体，用户导入按 FBX/OBJ 记录独立 MIME', async () => {
  const initial = defaultProject()
  const builtin = initial.assets[0]
  assert.equal(builtin?.source, 'builtin')
  assert.equal(builtin?.mimeType, 'model/gltf-binary')
  assert.equal(builtin?.sourceRef, 'ue/1/standard/stand')
  assert.equal(builtin?.bytes, 750464)
  assert.equal(builtin?.sha256, '5622c6150467fb96ff70d30eb3393286131c8523feaa3b78f80515d499cb1a14')
  assert.equal(builtin?.storageKey, undefined)
  await assert.rejects(
    loadModelFiles([{ name: 'actor.glb', bytes: new Uint8Array(750464) }], 'character', builtin),
    /512 KB/,
  )
  const fbx = addLocalModel(initial, {
    fileName: 'rig.fbx',
    bytes: 128,
    sha256: 'a'.repeat(64),
  })
  assert.equal(fbx.asset.mimeType, 'model/fbx')
  const obj = addLocalModel(initial, {
    fileName: 'prop.obj',
    bytes: 128,
    sha256: 'b'.repeat(64),
  })
  assert.equal(obj.asset.mimeType, 'model/obj')
})

test('多机位选择持久保存、可单选与全选，并拒绝未知机位', () => {
  const initial = defaultProject()
  assert.deepEqual(selectedCameraIds(initial), ['cam_1'])
  const added = addCamera(addCamera(initial).project).project
  assert.deepEqual(selectedCameraIds(added), ['cam_1', 'cam_2', 'cam_3'])
  const single = setCameraSelected(added, 'cam_2', false)
  assert.deepEqual(selectedCameraIds(single), ['cam_1', 'cam_3'])
  const all = selectAllCameras(single)
  assert.deepEqual(selectedCameraIds(all), ['cam_1', 'cam_2', 'cam_3'])
  assert.equal(selectAllCameras(all), all)
  assert.throws(() => setCameraSelected(all, 'missing', true), /机位不存在/)
})

test('配套文件顺序不影响版本，同长度替换贴图必须拒绝', async () => {
  const files = await Promise.all(
    ['textured-synth.obj', 'textured-synth.mtl', 'synth-checker.png'].map(async (name) => ({
      name,
      bytes: await fixture(name),
    })),
  )
  const original = await loadModelFiles(files, 'model')
  assert.equal((await loadModelFiles([...files].reverse(), 'model', original)).sha256, original.sha256)
  files[2]!.bytes[0] = 0
  await assert.rejects(loadModelFiles(files, 'model', original), /摘要与保存版本不一致/)
})
test('无效 Kd 不能以黑色或缺省材质通过', async () => {
  await assert.rejects(
    loadModelFiles(
      [
        { name: 'panel.obj', bytes: await fixture('textured-synth.obj') },
        { name: 'textured-synth.mtl', bytes: Buffer.from('newmtl Paint\nKd not-a-number 1 0') },
      ],
      'model',
    ),
    /材质颜色/,
  )
})

test('IC-GLB 合成骨骼独立调节左肘、保留右肘和绑定姿势，重开可恢复', async () => {
  const { Bone, Group } = await import('three')
  const { editObject } = await import('../app/ic-005/director-lab/edit-object.ts')
  const { poseActor } = await import('../app/ic-005/director-lab/ue-rig.ts')
  const root = new Group()
  for (const name of ['Bip001_L_Forearm_09', 'Bip001_R_Forearm_033']) {
    const bone = new Bone()
    bone.name = name
    root.add(bone)
  }
  const before = defaultProject()
  const after = editObject(before, 'char_1', { joint: 'leftElbow.bend', degrees: 60 })
  const saved = structuredClone(after)
  const actor = poseActor(
    root,
    saved.assets.find((a) => a.id === saved.objects[0]?.assetId)!,
  )
  assert.ok(Math.abs(actor.children[0]!.rotation.z + (35 * Math.PI) / 180) < 1e-6)
  assert.ok(Math.abs(actor.children[1]!.rotation.z - (25 * Math.PI) / 180) < 1e-6)
  assert.equal(root.children[0]?.rotation.z, 0)
  assert.notDeepEqual(before, after)
})
test('IC-GLB 旧内置模型确认前不修改，确认后只迁一次，保留自导入及原取景', async () => {
  const { projectOf } = await import('../app/ic-005/director-lab/document.ts')
  const { migrateActors } = await import('../app/ic-005/director-lab/ue-migration.ts')
  for (const [ref, hash, expected] of [
    [
      '/ic-005/models/director-mannequin-original.glb',
      '0ec35f74936a421e6338521f32b1d8a46e18c3d4404c52d4fd782140883521f9',
      'standard/stand',
    ],
    [
      '/ic-005/fixtures/mannequin-synth.obj',
      '472f0c802861c3b884fed9ebcefbc230bad98dc2fdaa36e331420a69c534ae29',
      'standard/stand',
    ],
    ['mannequin/v1/broad/sit', '', 'broad/sit'],
  ] as const) {
    const { project, prior } = await oldActor(ref, hash)
    const copy = structuredClone(prior)
    assert.throws(() => migrateActors(prior, () => false), /取消/)
    assert.deepEqual(prior, copy)
    const migrated = migrateActors(prior, () => true)
    const { parseLabDocument } = await import('../app/ic-005/director-lab/validation.ts')
    const result = projectOf(parseLabDocument(migrated))
    assert.ok(!migrated.media.some((m) => m.storageKey === 'director:model:legacy'))
    if (hash) assert.ok(JSON.stringify(migrated.nodes[1]?.metadata.sourceAssets).includes(hash))
    assert.equal(result.assets[0]?.sourceRef, 'ue/1/' + expected)
    assert.equal(result.assets[0]?.color, '#abcd12')
    assert.deepEqual(result.assets[1], project.assets[1])
    assert.deepEqual(result.objects, project.objects)
    assert.deepEqual(result.cameras, project.cameras)
    assert.deepEqual(migrated.edges, prior.edges)
    assert.equal(migrated.nodes[1]?.metadata.dataUrl, prior.nodes[1]?.metadata.dataUrl)
    assert.deepEqual(
      migrateActors(migrated, () => assert.fail('重复迁移')),
      migrated,
    )
    assert.deepEqual(prior, copy)
  }
})

async function oldActor(ref: string, hash: string) {
  const { createInitialDocument, projectOf, applyDirectorProject, appendDirectorCapture } =
    await import('../app/ic-005/director-lab/document.ts')
  const initial = createInitialDocument()
  const project = projectOf(initial)
  const asset = project.assets[0]!
  const obj = ref.endsWith('.obj')
  project.assets[0] = {
    id: asset.id,
    kind: 'character',
    source: obj ? 'fixture' : 'builtin',
    sourceRef: ref,
    name: '旧角色',
    color: '#abcd12',
    version: 2,
    ...(hash
      ? {
          bytes: obj ? 9709 : 78716,
          sha256: hash,
          storageKey: 'director:model:legacy',
          mimeType: obj ? 'model/obj' : 'model/gltf-binary',
        }
      : {}),
  }
  const local = { ...project.assets[0], id: 'local', source: 'local' as const }
  delete local.storageKey
  project.assets.push(local)
  project.objects[0]!.transform = { position: [1, 2, 3], scale: [0.8, 1, 1], rotation: [10, 20, 30] }
  const prior = appendDirectorCapture(applyDirectorProject(initial, project), {
    project,
    cameraId: 'cam_1',
    width: 1280,
    height: 720,
    dataUrl: 'data:image/png;base64,' + 'A'.repeat(64),
    bytes: 128,
    sha256: 'b'.repeat(64),
  }).document
  return { project, prior }
}

test('IC-DIR/07 同名对象不继承被删除目标的注视；删除末台机位失败且不改工程', async () => {
  const { changeItems } = await import('../app/ic-005/director-lab/object-actions.ts')
  const { addCharacter, updateCamera } = await import('../app/ic-005/director-lab/project.ts')
  const pair = addCharacter(defaultProject()).project
  const tracked = updateCamera(pair, 'cam_1', { targetObjectId: 'char_1' })
  const same = changeItems(tracked, ['object:char_2'], { name: '角色 1' }).project
  assert.equal(same.cameras[0]!.targetObjectId, 'char_1')
  const removed = changeItems(same, ['object:char_1'], 'delete').project
  assert.equal(removed.objects[0]!.name, '角色 1')
  assert.equal(removed.cameras[0]!.targetObjectId, undefined)
  assert.equal(removed.assets.length, 1)
  const before = structuredClone(removed)
  assert.throws(() => changeItems(removed, ['object:char_2', 'camera:cam_1'], 'delete'), /保留一个机位/)
  assert.deepEqual(removed, before)
})

test('IC-DIR/07 混合选择的复制、平移、删除跳过锁定项，机位与渲染素材保持独立', async () => {
  const { changeItems, sceneItems, itemKey } = await import('../app/ic-005/director-lab/object-actions.ts')
  const { editObject } = await import('../app/ic-005/director-lab/edit-object.ts')
  const { updateCamera } = await import('../app/ic-005/director-lab/project.ts')
  const project = addCamera(defaultProject()).project
  const locked = changeItems(project, ['camera:cam_1'], 'lock').project
  const keys = sceneItems(locked).map(itemKey)
  const copied = changeItems(locked, keys, 'copy')
  assert.equal(copied.selection.length, 2)
  const moved = changeItems(copied.project, keys, { move: [2, -1, 1] }).project
  assert.deepEqual(moved.cameras[0], locked.cameras[0])
  assert.deepEqual(moved.objects[1]!.transform.position, [0.5, 0, 0])
  assert.deepEqual(moved.objects[0]!.transform.position, [2, -1, 1])
  assert.equal(updateCamera(moved, 'cam_1', { fov: 70 }), moved)
  const posed = editObject(moved, moved.objects[1]!.id, { joint: 'head.pitch', degrees: 15 })
  assert.notEqual(posed.objects[0]!.assetId, posed.objects[1]!.assetId)
  const remaining = changeItems(posed, keys, 'delete').project
  assert.deepEqual(remaining.cameras[0], locked.cameras[0])
  assert.equal(remaining.objects.length, 1)
  assert.equal(remaining.assets.length, 1)
})

test('IC-DIR-MOTION 四种速度、注视、自动记录与撤销不污染静态取景', async () => {
  const { sampleMotion, recordMotion, editKey } = await import('../app/ic-005/director-lab/motion.ts')
  const base = defaultProject()
  base.cameras[0]!.targetObjectId = 'char_1'
  const { mutateProject } = await import('../app/ic-005/director-lab/project.ts')
  const end = mutateProject(base, (d) => {
    d.objects[0]!.transform.position = [4, 0, 0]
  })
  const keyed = recordMotion(base, base, end, 120, 'linear')
  assert.equal(keyed.timeline?.keys.length, 1)
  assert.deepEqual(keyed.objects, base.objects)
  const key = keyed.timeline!.keys[0]!
  for (const [easing, points] of [
    ['linear', [1, 2, 3]],
    ['ease-in', [0.37386, 1.26143, 2.48745]],
    ['ease-out', [1.51255, 2.73857, 3.62614]],
    ['ease-in-out', [0.51665, 2, 3.48335]],
  ] as const) {
    const p = editKey(keyed, { ...key, easing }, 'set')
    const at = (frame: number) => sampleMotion(p, frame).objects[0]!.transform.position[0]
    assert.equal(at(0), 0)
    assert.equal(at(120), 4)
    for (const [index, value] of points.entries()) assert.ok(Math.abs(at(30 * (index + 1)) - value) < 0.001)
    assert.ok(sampleMotion(p, 60).cameras[0]!.transform.rotation[1] > 0)
  }
  const moved = editKey(keyed, key, 'move', 60)
  assert.equal(moved.timeline!.keys[0]!.frame, 60)
  const copied = editKey(moved, moved.timeline!.keys[0]!, 'copy', 90)
  assert.equal(copied.timeline!.keys.length, 2)
  assert.throws(() => editKey(copied, copied.timeline!.keys[0]!, 'move', 90), /已有关键帧/)
  assert.equal(editKey(copied, copied.timeline!.keys[0]!, 'delete').timeline!.keys.length, 1)
  assert.equal(base.timeline, undefined)
})
test('IC-DIR/05 同姿势阵列实例在首帧前已有匹配蒙皮的局部包围球，骨架独立', async () => {
  const { Bone, BufferGeometry, Float32BufferAttribute, Skeleton, SkinnedMesh, Vector3 } =
    await import('three')
  const { poseActor } = await import('../app/ic-005/director-lab/ue-rig.ts')
  const { placeModel } = await import('../app/ic-005/director-lab/draw-models.ts')
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([1, 0, 0, 3, 0, 0], 3))
  geometry.setAttribute('skinIndex', new Float32BufferAttribute(Array(8).fill(0), 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4))
  const source = new SkinnedMesh(geometry)
  const bone = new Bone()
  bone.name = 'Bip001_L_Forearm_09'
  source.add(bone)
  source.bind(new Skeleton([bone]))
  const project = defaultProject()
  const posed = poseActor(source, project.assets[0]!)
  const instances = [0, 10].map((x) => {
    const group = placeModel(project.objects[0]!, posed)
    group.position.x = x
    group.updateMatrixWorld(true)
    const mesh = group.children[0]
    assert.ok(mesh instanceof SkinnedMesh)
    assert.ok(mesh.boundingSphere)
    const center = mesh
      .getVertexPosition(0, new Vector3())
      .lerp(mesh.getVertexPosition(1, new Vector3()), 0.5)
    assert.ok(mesh.boundingSphere.center.distanceTo(center) < 1e-6)
    assert.ok(Math.abs(mesh.boundingSphere.radius - 1) < 1e-6)
    return mesh
  })
  assert.notEqual(instances[0]!.skeleton.bones[0], instances[1]!.skeleton.bones[0])
  assert.equal(source.boundingSphere, null)
})

test('IC-DIR/05 大阵列拖动减少三角面，保留蒙皮数据和完整取景几何', async () => {
  const { SphereGeometry, Float32BufferAttribute } = await import('three')
  const { MeshoptSimplifier } = await import('meshoptimizer/simplifier')
  const { crowdPreviewGeometry } = await import('../app/ic-005/director-lab/crowd-preview-geometry.ts')
  await MeshoptSimplifier.ready
  const full = new SphereGeometry(1, 80, 64)
  const original = full.index!.array.slice()
  full.setAttribute(
    'skinWeight',
    new Float32BufferAttribute(new Float32Array(full.getAttribute('position').count * 4), 4),
  )
  const preview = crowdPreviewGeometry(full)
  assert.ok(preview.index && preview.index.count > 0 && preview.index.count < original.length / 4)
  assert.equal(preview.getAttribute('position'), full.getAttribute('position'))
  assert.equal(preview.getAttribute('skinWeight'), full.getAttribute('skinWeight'))
  assert.deepEqual(full.index!.array, original)
})
