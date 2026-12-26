import { runAdapter } from '../adapter.mts'
import {
  cycleCameraControl,
  defaultCameraControl,
  setCameraEnabled,
  parseCameraControl,
} from '../../../apps/web/app/ic-004/panorama-lab/camera-control.ts'
import {
  defaultPanoramaView,
  rotatePanoramaView,
  zoomPanoramaView,
  exportPanoramaView,
  importPanoramaView,
  saveStoredPanoramaView,
  loadStoredPanoramaView,
  type PanoramaView,
} from '../../../apps/web/app/ic-004/panorama-lab/panorama-view.ts'
import {
  createPixelBuffer,
  renderPanorama,
} from '../../../apps/web/app/ic-004/panorama-lab/panorama-render.ts'
const { CanvasProjectStore, createEmptyCanvasDocument } =
  await import('../../../apps/api/src/canvas/index.ts')
type Input =
  | { camera: true; step: number }
  | {
      source: string
      target: string
      view: PanoramaView
      rotate: [number, number]
      zoom: number
      invalidPitch?: number
    }
function cameraRoundtrip(step: number) {
  const initial = defaultCameraControl()
  const focal = cycleCameraControl(setCameraEnabled(initial, true), 'focalLength', step)
  const cameraControl = cycleCameraControl(focal, 'aperture', step)
  const store = new CanvasProjectStore()
  const scope = {
    workspaceId: 'test',
    workbench: 'ic' as const,
    ownerNamespace: 'ns_0123456789abcdef0123456789abcdef',
  }
  store.create({
    scope,
    name: '镜头',
    document: {
      ...createEmptyCanvasDocument(),
      nodes: [
        {
          id: 'grid',
          type: 'image',
          title: '格网',
          position: { x: 1, y: 2 },
          width: 200,
          height: 100,
          metadata: { cameraControl, storageKey: 'grid' },
        },
      ],
      media: [{ storageKey: 'grid', path: 'grid.png', mimeType: 'image/png', bytes: 24 }],
    },
  })
  const [copy] = store.importPackage({ scope, package: store.exportPackage({ scope }) })
  const parsed = parseCameraControl(copy!.document.nodes[0]!.metadata.cameraControl)
  if (!parsed.ok) throw new Error(parsed.reason)
  const lens = parsed.value
  return {
    before: [initial.enabled, initial.focalLength, initial.aperture],
    after: [lens.enabled, lens.focalLength, lens.aperture],
  }
}
await runAdapter((input: Input | { editCamera: boolean }) => {
  if ('editCamera' in input) {
    const edit = input.editCamera
    const initial = defaultCameraControl()
    const camera = edit
      ? setCameraEnabled(
          cycleCameraControl(cycleCameraControl(initial, 'focalLength', 1), 'aperture', 1),
          true,
        )
      : initial
    const result = parseCameraControl(JSON.parse(JSON.stringify(camera)) as unknown)
    if (!result.ok) throw Error(result.reason)
    return [result.value.enabled, result.value.focalLength, result.value.aperture]
  }
  if ('camera' in input) return cameraRoundtrip(input.step)
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  }
  const old = saveStoredPanoramaView(storage, input.target, defaultPanoramaView())
  if (!old.ok) throw new Error(old.reason)
  const edited = zoomPanoramaView(rotatePanoramaView(input.view, ...input.rotate), input.zoom)
  const archive = exportPanoramaView({ key: input.source }, edited)
  if (!archive.ok) throw new Error(archive.reason)
  if (input.invalidPitch !== undefined) archive.value.view.pitch = input.invalidPitch
  const { ok } = importPanoramaView(storage, { key: input.target }, JSON.stringify(archive.value))
  const loaded = loadStoredPanoramaView(storage, input.target)
  if (loaded.status !== 'stored') throw new Error('缺失图源记录')
  const grid = createPixelBuffer(4, 2)
  for (let i = 0; i < 8; i++) grid.data[i * 4] = i + 1
  const center = createPixelBuffer(1, 1)
  renderPanorama(grid, loaded.view, center)
  return { ok, view: loaded.view, red: center.data[0] }
})
