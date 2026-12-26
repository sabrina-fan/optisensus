import { sample } from '../sample.mts'
import {
  defaultCameraControl,
  cycleCameraControl,
  setCameraEnabled,
  parseCameraControl,
} from '../../../apps/web/app/ic-004/panorama-lab/camera-control.ts'
sample((edit: boolean) => {
  const initial = defaultCameraControl()
  const camera = edit
    ? setCameraEnabled(cycleCameraControl(cycleCameraControl(initial, 'focalLength', 1), 'aperture', 1), true)
    : initial
  const result = parseCameraControl(JSON.parse(JSON.stringify(camera)) as unknown)
  if (!result.ok) throw Error(result.reason)
  return [result.value.enabled, result.value.focalLength, result.value.aperture]
})
