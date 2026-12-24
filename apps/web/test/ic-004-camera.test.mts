import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  APERTURES,
  CAMERA_PROFILES,
  FOCAL_LENGTHS,
  LENS_PROFILES,
  apertureMeta,
  applyCameraPrompt,
  cameraProfile,
  cycleCameraControl,
  defaultCameraControl,
  focalLengthMeta,
  lensProfile,
  parseCameraControl,
  setCameraEnabled,
  type CameraControl,
} from '../app/ic-004/panorama-lab/camera-control.ts'
import { PANORAMA_SOURCES } from '../app/ic-004/panorama-lab/fixtures.ts'
import { buildImportedNode, importNodeSummary } from '../app/ic-004/panorama-lab/import-model.ts'

test('摄像机默认关闭 50mm f/4，逐项切换至 65mm f/5.6 并遵守边界', () => {
  const initial = defaultCameraControl()
  assert.deepEqual(initial, {
    enabled: false,
    camera: 'panavision_dxl2',
    lens: 'arri_signature_prime',
    focalLength: 50,
    aperture: 4,
  })
  assert.equal(CAMERA_PROFILES.length, 8)
  assert.equal(LENS_PROFILES.length, 8)
  assert.deepEqual(FOCAL_LENGTHS, [14, 18, 24, 35, 40, 50, 65, 85, 100, 135, 200])
  assert.deepEqual(APERTURES, [1.2, 1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16])
  assert.equal(cameraProfile(initial).label, 'Panavision DXL2')
  assert.equal(lensProfile(initial).label, 'ARRI Signature Prime')
  assert.equal(focalLengthMeta(initial.focalLength)?.zhName, '标准')
  assert.equal(apertureMeta(initial.aperture)?.zhName, '中光圈')

  const focal = cycleCameraControl(initial, 'focalLength', 1)
  assert.equal(focal.focalLength, 65)
  assert.equal(focalLengthMeta(focal.focalLength)?.zhName, '中焦')
  const aperture = cycleCameraControl(focal, 'aperture', 1)
  assert.equal(aperture.aperture, 5.6)
  assert.equal(apertureMeta(aperture.aperture)?.zhName, '中光圈')
  const edited = { ...aperture, enabled: true }
  assert.deepEqual(edited, {
    enabled: true,
    camera: 'panavision_dxl2',
    lens: 'arri_signature_prime',
    focalLength: 65,
    aperture: 5.6,
  })
  assert.deepEqual(setCameraEnabled(defaultCameraControl(), true), {
    ...defaultCameraControl(),
    enabled: true,
  })
  assert.equal(setCameraEnabled(initial, true).enabled, true)
  assert.equal(setCameraEnabled(edited, false).enabled, false)

  assert.equal(cycleCameraControl(initial, 'focalLength', -1).focalLength, 40)
  assert.equal(cycleCameraControl(edited, 'focalLength', 1).focalLength, 85)
  assert.equal(cycleCameraControl({ ...initial, focalLength: 14 }, 'focalLength', -1).focalLength, 14)
  assert.equal(cycleCameraControl({ ...initial, aperture: 16 }, 'aperture', 1).aperture, 16)
  assert.equal(cycleCameraControl(initial, 'camera', 1).camera, 'arri_alexa_mini_lf')
  assert.equal(cycleCameraControl(initial, 'camera', -1).camera, 'panavision_dxl2')
  assert.equal(cycleCameraControl(initial, 'lens', 1).lens, 'cooke_s7i')
})

test('摄像机参数严格解析，非法参数返回错误', () => {
  const valid = { enabled: true, camera: 'sony_fx6', lens: 'macro_100mm', focalLength: 200, aperture: 1.2 }
  assert.deepEqual(parseCameraControl(valid), { ok: true, value: valid })
  const invalid: unknown[] = [
    null,
    [],
    { ...valid, enabled: 1 },
    { ...valid, camera: 'unknown' },
    { ...valid, lens: 'unknown' },
    { ...valid, focalLength: 55 },
    { ...valid, aperture: 3.5 },
    { ...valid, extra: true },
    { enabled: true, camera: 'sony_fx6', lens: 'macro_100mm', focalLength: 200 },
  ]
  for (const value of invalid) {
    const parsed = parseCameraControl(value)
    assert.equal(parsed.ok, false)
  }
})

test('摄像机提示词在开启时附上机型、镜头、焦距与光圈分类', () => {
  const disabled = defaultCameraControl()
  assert.equal(applyCameraPrompt('合成主体：黄昏湖畔场景', disabled), '合成主体：黄昏湖畔场景')
  assert.equal(applyCameraPrompt('', undefined), '')

  const edited: CameraControl = {
    enabled: true,
    camera: 'panavision_dxl2',
    lens: 'arri_signature_prime',
    focalLength: 65,
    aperture: 5.6,
  }
  const prompt = applyCameraPrompt('合成主体：黄昏湖畔场景', edited)
  assert.ok(prompt.startsWith('合成主体：黄昏湖畔场景, '))
  assert.match(prompt, /Panavision DXL2/)
  assert.match(prompt, /ARRI Signature Prime/)
  assert.match(prompt, /65mm short-telephoto/)
  assert.match(prompt, /f\/5\.6, balanced depth of field/)
  assert.match(prompt, /focal: 65mm · aperture: f\/5\.6/)
  assert.match(prompt, /do not add any physical camera/)
  const empty = applyCameraPrompt('', edited)
  assert.ok(empty.startsWith('the following parameters describe the virtual camera'))
  assert.ok(!empty.startsWith(', '))
  const wide = applyCameraPrompt('主体', { ...edited, focalLength: 14, aperture: 1.2 })
  assert.match(wide, /14mm ultra-wide-angle/)
  assert.match(wide, /f\/1\.2, extremely shallow depth of field/)
})

test('合成全景夹具为 2:1 PNG，摘要与登记图源一致', () => {
  assert.equal(PANORAMA_SOURCES.length, 2)
  for (const source of PANORAMA_SOURCES) {
    const bytes = readFileSync(new URL(`../public${source.path}`, import.meta.url))
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a')
    assert.equal(bytes.readUInt32BE(16), 1024)
    assert.equal(bytes.readUInt32BE(20), 512)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), source.digest)
  }
})

test('2:1 图像可构造全景节点与普通图片节点，尺寸与投影字段正确', () => {
  const inspection = {
    name: 'grid.png',
    width: 1024,
    height: 512,
    bytes: 9381,
    mimeType: 'image/png',
    isPanoramaRatio: true,
  }
  const panorama = buildImportedNode(1, inspection, 'panorama')
  assert.deepEqual(panorama, {
    id: 1,
    name: 'grid.png',
    type: 'panorama',
    width: 340,
    height: 170,
    projection: 'equirectangular',
  })
  const image = buildImportedNode(2, inspection, 'image')
  assert.deepEqual(image, {
    id: 2,
    name: 'grid.png',
    type: 'image',
    width: 240,
    height: 120,
    projection: '',
  })
  assert.match(
    importNodeSummary(panorama),
    /全景节点 #1 · grid\.png · 340×170 · 2:1 · projection=equirectangular/,
  )
  assert.match(importNodeSummary(image), /普通图片节点 #2 · grid\.png · 240×120/)
})
