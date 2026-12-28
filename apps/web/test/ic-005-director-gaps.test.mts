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
