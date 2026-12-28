import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawPanorama } from '../app/ic-005/director-lab/panorama-backdrop.ts'
import { cameraBasis } from '../app/ic-005/director-lab/math.ts'
import { defaultProject } from '../app/ic-005/director-lab/project.ts'

test('全景球面投影随水平旋转和半径改变，并保留源像素色彩', () => {
  const width = 96
  const height = 54
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      pixels[i] = x < width / 2 ? 40 : 220
      pixels[i + 1] = y < height / 2 ? 80 : 160
      pixels[i + 2] = 33
      pixels[i + 3] = 255
    }
  }
  const project = defaultProject()
  const basis = cameraBasis(project.cameras[0]!)
  const panorama = {
    sourceNodeId: 'panorama-1',
    sourceSha256: 'a'.repeat(64),
    name: '合成全景',
    mimeType: 'image/png' as const,
    bytes: 1234,
    yaw: 0,
    radius: 60,
  }
  const render = (yaw: number, radius: number) => {
    let result: ImageData | undefined
    drawPanorama({
      ctx: {
        createImageData: (w: number, h: number) =>
          ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) as ImageData,
        putImageData: (image: ImageData) => {
          result = image
        },
      } as unknown as CanvasRenderingContext2D,
      width: 32,
      height: 18,
      source: { width, height, data: pixels },
      basis,
      panorama: { ...panorama, yaw, radius },
      backgroundColor: '#102030',
    })
    assert.ok(result)
    return result
  }
  const natural = render(0, 60)
  const turned = render(100, 60)
  const near = render(0, 10)
  assert.notDeepEqual(Array.from(natural.data), Array.from(turned.data))
  assert.notDeepEqual(Array.from(natural.data), Array.from(near.data))
  assert.equal(natural.data[3], 255)
  assert.ok(natural.data.some((value, index) => index % 4 === 2 && value === 33))
})

test('全景来源只接受画布连接，断开连接或移除来源不泄露旧图', async () => {
  const { createInitialDocument } = await import('../app/ic-005/director-lab/document.ts')
  const { panoramaCandidates, panoramaBytes } = await import('../app/ic-005/director-lab/panorama-source.ts')
  const document = createInitialDocument()
  document.directorId = 'director-1'
  document.nodes.push({
    id: 'panorama-1',
    type: 'panorama',
    title: '合成全景',
    position: { x: 0, y: 0 },
    width: 288,
    height: 232,
    ports: [],
    metadata: { mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' },
  })
  assert.equal(panoramaCandidates(document).length, 0)
  await assert.rejects(() => panoramaBytes(document, 'panorama-1'), /连接已移除/u)
  document.edges.push({
    id: 'edge-panorama',
    fromNodeId: 'panorama-1',
    fromPortId: 'out',
    toNodeId: 'director-1',
    toPortId: 'in',
  })
  assert.equal(panoramaCandidates(document).length, 1)
  document.nodes.splice(
    document.nodes.findIndex((node) => node.id === 'panorama-1'),
    1,
  )
  await assert.rejects(() => panoramaBytes(document, 'panorama-1'), /已不存在/u)
})

test('导演台场景校验拒绝非法全景来源、范围和超限配置', async () => {
  const { parseDirectorProject } = await import('../app/ic-005/director-lab/validation.ts')
  const project = defaultProject()
  const panorama = {
    sourceNodeId: 'panorama-1',
    sourceSha256: 'b'.repeat(64),
    name: '合成全景',
    mimeType: 'image/png' as const,
    bytes: 100,
    yaw: 12,
    radius: 60,
  }
  assert.equal(
    parseDirectorProject({ ...project, scene: { ...project.scene, panorama } }).scene.panorama?.yaw,
    12,
  )
  for (const invalid of [
    { ...panorama, mimeType: 'image/svg+xml' },
    { ...panorama, bytes: 0 },
    { ...panorama, sourceNodeId: 'bad/id' },
    { ...panorama, name: 'x'.repeat(201) },
    { ...panorama, bytes: 512 * 1024 + 1 },
    { ...panorama, yaw: 181 },
    { ...panorama, radius: 9 },
    { ...panorama, sourceSha256: 'bad' },
  ]) {
    assert.throws(() => parseDirectorProject({ ...project, scene: { ...project.scene, panorama: invalid } }))
  }
})

test('全景归档只读对应画布版本，拒绝出边、越权、截断、超长与错误摘要', async (t) => {
  const { createInitialDocument } = await import('../app/ic-005/director-lab/document.ts')
  const { panoramaBytes, panoramaDigest } = await import('../app/ic-005/director-lab/panorama-source.ts')
  const doc = createInitialDocument()
  const source = new Uint8Array(512 * 1024 + 1)
  doc.media.push({
    storageKey: 'p',
    path: 'p.png',
    bytes: source.length,
    mimeType: 'image/png',
    sha256: await panoramaDigest(source),
  })
  doc.nodes.push({
    id: 'pano',
    type: 'panorama',
    title: '归档',
    width: 200,
    height: 120,
    position: { x: 0, y: 0 },
    ports: [],
    metadata: { storageKey: 'p' },
  })
  const load = () => panoramaBytes(doc, 'pano', { canvasId: 'test', workspaceId: 'scope', canvasVersion: 7 })
  let status = 200
  let body = source
  const request = t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    assert.equal(input, '/api/ic/canvas/scope/canvases/test/media/preview?version=7&nodeId=pano')
    assert.equal(options.redirect, 'error')
    return new Response(body, { status, headers: { 'content-type': 'image/png' } })
  })
  doc.edges.push({ id: 'e', fromNodeId: 'director-1', fromPortId: 'out', toNodeId: 'pano', toPortId: 'in' })
  await assert.rejects(load, /连接已移除/u)
  assert.equal(request.mock.callCount(), 0)
  doc.edges[0] = { id: 'e', fromNodeId: 'pano', fromPortId: 'out', toNodeId: 'director-1', toPortId: 'in' }
  assert.deepEqual((await load()).bytes, source)
  status = 403
  await assert.rejects(load, /无权读取/u)
  status = 200
  body = source.slice(1)
  await assert.rejects(load, /不完整/u)
  body = new Uint8Array(source.length + 1)
  await assert.rejects(load, /大小已变化/u)
  body = source.slice()
  body[0] = 1
  await assert.rejects(load, /摘要不匹配/u)
})
