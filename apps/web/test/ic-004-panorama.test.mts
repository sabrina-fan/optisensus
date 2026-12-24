import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  defaultPanoramaView,
  dragPanoramaView,
  exportPanoramaView,
  importPanoramaView,
  loadStoredPanoramaView,
  panoramaStorageKey,
  parsePanoramaExport,
  parsePanoramaView,
  rotatePanoramaView,
  saveStoredPanoramaView,
  serializePanoramaView,
  zoomPanoramaView,
  type KeyValueStorage,
} from '../app/ic-004/panorama-lab/panorama-view.ts'
import {
  createPixelBuffer,
  renderPanorama,
  sampleSourcePixel,
  vectorToLongitudeLatitude,
  viewDirection,
} from '../app/ic-004/panorama-lab/panorama-render.ts'

class MemoryStorage implements KeyValueStorage {
  readonly entries = new Map<string, string>()

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, value)
  }
}

const GRID = { key: 'image:grid', digest: 'a'.repeat(64) }
const ALT = { key: 'image:grid-alt', digest: 'b'.repeat(64) }

test('全景视角参数默认值、严格校验与拖拽/缩放边界', () => {
  assert.deepEqual(defaultPanoramaView(), { yaw: 0, pitch: 0, fov: 60 })
  assert.deepEqual(parsePanoramaView({ yaw: -180, pitch: 90, fov: 25 }), {
    ok: true,
    value: { yaw: -180, pitch: 90, fov: 25 },
  })
  assert.deepEqual(parsePanoramaView({ yaw: 180, pitch: -90, fov: 110 }), {
    ok: true,
    value: { yaw: 180, pitch: -90, fov: 110 },
  })
  assert.deepEqual(rotatePanoramaView({ yaw: 170, pitch: 80, fov: 50 }, 20, 20), {
    yaw: -170,
    pitch: 90,
    fov: 50,
  })
  assert.deepEqual(rotatePanoramaView({ yaw: -170, pitch: -80, fov: 50 }, -20, -20), {
    yaw: 170,
    pitch: -90,
    fov: 50,
  })
  assert.deepEqual(zoomPanoramaView({ yaw: 12, pitch: 3, fov: 30 }, -20), {
    yaw: 12,
    pitch: 3,
    fov: 25,
  })
  assert.deepEqual(zoomPanoramaView({ yaw: 12, pitch: 3, fov: 100 }, 20), {
    yaw: 12,
    pitch: 3,
    fov: 110,
  })
  const dragged = dragPanoramaView({ yaw: 0, pitch: 0, fov: 60 }, -50, 20, {
    width: 400,
    height: 200,
  })
  assert.ok(dragged.yaw > 0)
  assert.ok(dragged.pitch > 0)
  assert.equal(dragged.fov, 60)
  const clampedDrag = dragPanoramaView({ yaw: 0, pitch: 85, fov: 60 }, 0, 100, {
    width: 400,
    height: 200,
  })
  assert.equal(clampedDrag.pitch, 90)
  const zeroViewport = { yaw: 12, pitch: 3, fov: 60 }
  assert.deepEqual(dragPanoramaView(zeroViewport, -50, 20, { width: 0, height: 0 }), zeroViewport)
})

test('全景视角参数非法类型、缺失字段、额外字段与越界值被拒绝', () => {
  const invalid: unknown[] = [
    null,
    [],
    { yaw: 0, pitch: 0 },
    { yaw: 0, pitch: 0, fov: 60, extra: 1 },
    { yaw: 181, pitch: 0, fov: 60 },
    { yaw: -181, pitch: 0, fov: 60 },
    { yaw: 0, pitch: 91, fov: 60 },
    { yaw: 0, pitch: -91, fov: 60 },
    { yaw: 0, pitch: 0, fov: 24 },
    { yaw: 0, pitch: 0, fov: 111 },
    { yaw: Number.NaN, pitch: 0, fov: 60 },
    { yaw: '30', pitch: 0, fov: 60 },
    { yaw: 0, pitch: Number.POSITIVE_INFINITY, fov: 60 },
  ]
  for (const value of invalid) {
    const parsed = parsePanoramaView(value)
    assert.equal(parsed.ok, false)
    if (!parsed.ok) assert.ok(parsed.reason.length > 0)
  }
})

test('视角按图源存入存储，非法写入不破坏旧记录，损坏记录不覆盖', () => {
  const storage = new MemoryStorage()
  const initial = loadStoredPanoramaView(storage, GRID.key)
  assert.deepEqual(initial, { status: 'default', view: defaultPanoramaView() })
  assert.equal(portraitCount(storage), 0)

  const viewA = { yaw: 45, pitch: 15, fov: 40 }
  const saved = saveStoredPanoramaView(storage, GRID.key, viewA)
  assert.deepEqual(saved, { ok: true, value: viewA })
  const rawBefore = storage.getItem(panoramaStorageKey(GRID.key))
  assert.ok(rawBefore !== null)
  assert.deepEqual(JSON.parse(rawBefore) as unknown, {
    version: 1,
    sourceKey: 'image:grid',
    view: viewA,
  })

  for (const invalid of [
    { yaw: 181, pitch: 0, fov: 60 },
    { yaw: 0, pitch: 0, fov: 20 },
    { yaw: 0, pitch: 0, fov: 60, extra: true },
    null,
  ]) {
    const rejected = saveStoredPanoramaView(storage, GRID.key, invalid)
    assert.equal(rejected.ok, false)
    assert.equal(storage.getItem(panoramaStorageKey(GRID.key)), rawBefore)
  }
  assert.deepEqual(loadStoredPanoramaView(storage, GRID.key), {
    status: 'stored',
    view: viewA,
  })

  const viewB = { yaw: -30, pitch: -10, fov: 75 }
  assert.equal(saveStoredPanoramaView(storage, ALT.key, viewB).ok, true)
  assert.deepEqual(loadStoredPanoramaView(storage, ALT.key), {
    status: 'stored',
    view: viewB,
  })
  assert.deepEqual(loadStoredPanoramaView(storage, GRID.key), {
    status: 'stored',
    view: viewA,
  })

  storage.setItem(panoramaStorageKey('image:corrupt'), '{"version":1,"view":{"yaw":999}}')
  const corruptRaw = storage.getItem(panoramaStorageKey('image:corrupt'))
  const corrupt = loadStoredPanoramaView(storage, 'image:corrupt')
  assert.equal(corrupt.status, 'corrupt')
  assert.deepEqual(corrupt.view, defaultPanoramaView())
  assert.equal(storage.getItem(panoramaStorageKey('image:corrupt')), corruptRaw)
})

test('按同一图源导出并回读视角参数，图源不匹配或非法参数不改写原记录', () => {
  const storage = new MemoryStorage()
  const view = { yaw: -75, pitch: 20, fov: 42 }
  assert.equal(saveStoredPanoramaView(storage, GRID.key, view).ok, true)
  const rawBefore = storage.getItem(panoramaStorageKey(GRID.key))

  const exported = exportPanoramaView(GRID, view)
  assert.equal(exported.ok, true)
  if (!exported.ok) return
  assert.deepEqual(exported.value, {
    app: 'optisensus-panorama-view',
    version: 1,
    sourceKey: 'image:grid',
    sourceDigest: GRID.digest,
    view,
  })
  const serialized = serializePanoramaView(GRID, view)
  assert.equal(serialized.ok, true)
  if (!serialized.ok) return
  assert.deepEqual(JSON.parse(serialized.value) as unknown, exported.value)
  assert.deepEqual(parsePanoramaExport(serialized.value), exported)

  const rejectedInputs: unknown[] = [
    '{bad json',
    JSON.stringify({ ...exported.value, sourceKey: ALT.key }),
    JSON.stringify({ ...exported.value, sourceDigest: ALT.digest }),
    JSON.stringify({ ...exported.value, view: { yaw: 181, pitch: 0, fov: 60 } }),
    JSON.stringify({ ...exported.value, view: { yaw: 0, pitch: 0, fov: 60, zoom: 2 } }),
    JSON.stringify({ ...exported.value, version: 2 }),
    JSON.stringify({ ...exported.value, app: 'other' }),
    JSON.stringify({ ...exported.value, extra: 1 }),
  ]
  for (const raw of rejectedInputs) {
    const imported = importPanoramaView(storage, GRID, raw)
    assert.equal(imported.ok, false)
    assert.equal(storage.getItem(panoramaStorageKey(GRID.key)), rawBefore)
  }

  const changed = { yaw: 10, pitch: -5, fov: 80 }
  assert.equal(saveStoredPanoramaView(storage, GRID.key, changed).ok, true)
  const roundtrip = importPanoramaView(storage, GRID, serialized.value)
  assert.deepEqual(roundtrip, { ok: true, value: view })
  assert.deepEqual(loadStoredPanoramaView(storage, GRID.key), { status: 'stored', view })

  const partial = JSON.stringify({
    app: 'optisensus-panorama-view',
    version: 1,
    sourceKey: 'image:grid',
    view,
  })
  assert.equal(importPanoramaView(storage, GRID, partial).ok, true)
})

function portraitCount(storage: MemoryStorage): number {
  return storage.entries.size
}

function analyticColor(latitude: number, longitude: number): readonly [number, number, number] {
  if (latitude > 45) return [250, 230, 30]
  if (latitude < -45) return [30, 220, 230]
  if (longitude >= -45 && longitude < 45) return [250, 250, 250]
  if (longitude >= 45 && longitude < 135) return [230, 40, 40]
  if (longitude >= -135 && longitude < -45) return [40, 80, 230]
  return [40, 200, 60]
}

function analyticSource(): ReturnType<typeof createPixelBuffer> {
  const source = createPixelBuffer(360, 180)
  for (let y = 0; y < source.height; y += 1) {
    const latitude = 90 - ((y + 0.5) / source.height) * 180
    for (let x = 0; x < source.width; x += 1) {
      const longitude = ((x + 0.5) / source.width) * 360 - 180
      const [r, g, b] = analyticColor(latitude, longitude)
      const index = (y * source.width + x) * 4
      source.data[index] = r
      source.data[index + 1] = g
      source.data[index + 2] = b
      source.data[index + 3] = 255
    }
  }
  return source
}

function centerPixel(target: ReturnType<typeof createPixelBuffer>): number[] {
  const x = Math.floor(target.width / 2)
  const y = Math.floor(target.height / 2)
  const index = (y * target.width + x) * 4
  return Array.from(target.data.slice(index, index + 4))
}

test('球面投影方向、等距柱状采样与旋转/俯仰/缩放渲染中心对应', () => {
  const center = viewDirection({ yaw: 30, pitch: -10, fov: 50 }, 0, 0, 2)
  const lonlat = vectorToLongitudeLatitude(center)
  assert.ok(Math.abs(lonlat.longitude - 30) < 1e-9)
  assert.ok(Math.abs(lonlat.latitude - -10) < 1e-9)
  const right = vectorToLongitudeLatitude(viewDirection({ yaw: 0, pitch: 0, fov: 60 }, 0.25, 0, 2))
  const up = vectorToLongitudeLatitude(viewDirection({ yaw: 0, pitch: 0, fov: 60 }, 0, -0.25, 2))
  assert.ok(right.longitude > 0)
  assert.ok(Math.abs(right.latitude) < 1e-9)
  assert.ok(up.latitude > 0)
  assert.ok(Math.abs(up.longitude) < 1e-9)

  const source = analyticSource()
  assert.deepEqual(Array.from(sampleSourcePixel(source, 0, 0).slice(0, 3)), [250, 250, 250])
  assert.deepEqual(Array.from(sampleSourcePixel(source, 90, 0).slice(0, 3)), [230, 40, 40])
  assert.deepEqual(Array.from(sampleSourcePixel(source, -90, 0).slice(0, 3)), [40, 80, 230])
  assert.deepEqual(Array.from(sampleSourcePixel(source, 180, 0).slice(0, 3)), [40, 200, 60])
  assert.deepEqual(Array.from(sampleSourcePixel(source, 0, 60).slice(0, 3)), [250, 230, 30])
  assert.deepEqual(Array.from(sampleSourcePixel(source, 0, -60).slice(0, 3)), [30, 220, 230])
  const wrapped = sampleSourcePixel(source, 370, 0)
  const ten = sampleSourcePixel(source, 10, 0)
  assert.deepEqual(Array.from(wrapped), Array.from(ten))

  const target = createPixelBuffer(120, 60)
  renderPanorama(source, { yaw: 0, pitch: 0, fov: 60 }, target)
  assert.deepEqual(centerPixel(target), [250, 250, 250, 255])
  renderPanorama(source, { yaw: 90, pitch: 0, fov: 60 }, target)
  assert.deepEqual(centerPixel(target), [230, 40, 40, 255])
  renderPanorama(source, { yaw: -90, pitch: 0, fov: 60 }, target)
  assert.deepEqual(centerPixel(target), [40, 80, 230, 255])
  renderPanorama(source, { yaw: 180, pitch: 0, fov: 60 }, target)
  assert.deepEqual(centerPixel(target), [40, 200, 60, 255])
  renderPanorama(source, { yaw: 0, pitch: 60, fov: 60 }, target)
  assert.deepEqual(centerPixel(target), [250, 230, 30, 255])
  renderPanorama(source, { yaw: 0, pitch: -60, fov: 60 }, target)
  assert.deepEqual(centerPixel(target), [30, 220, 230, 255])

  const wide = createPixelBuffer(120, 60)
  const narrow = createPixelBuffer(120, 60)
  renderPanorama(source, { yaw: 0, pitch: 0, fov: 100 }, wide)
  renderPanorama(source, { yaw: 0, pitch: 0, fov: 30 }, narrow)
  const edgeIndex = (30 * wide.width + 2) * 4
  const wideEdge = Array.from(wide.data.slice(edgeIndex, edgeIndex + 3))
  const narrowEdge = Array.from(narrow.data.slice(edgeIndex, edgeIndex + 3))
  assert.deepEqual(wideEdge, [40, 80, 230])
  assert.deepEqual(narrowEdge, [250, 250, 250])
})
