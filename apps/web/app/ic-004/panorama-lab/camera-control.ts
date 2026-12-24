import {
  APERTURES,
  APERTURE_TEXT,
  CAMERA_PROFILES,
  FOCAL_LENGTHS,
  FOCAL_TEXT,
  LENS_PROFILES,
  type Aperture,
  type CameraId,
  type CameraProfile,
  type FocalLength,
  type LensId,
  type LensProfile,
} from './camera-catalog.ts'
import { hasExactKeys, isRecord, type ParseResult } from './validation.ts'

export { APERTURES, CAMERA_PROFILES, FOCAL_LENGTHS, LENS_PROFILES } from './camera-catalog.ts'

const CAMERA_IDS = CAMERA_PROFILES.map((profile) => profile.id)
const LENS_IDS = LENS_PROFILES.map((profile) => profile.id)

export type CameraField = 'camera' | 'lens' | 'focalLength' | 'aperture'
export type FocalLengthMeta = {
  value: FocalLength
  zhName: string
  classification: string
  perspective: string
  useCase: string
}
export type ApertureMeta = { value: Aperture; zhName: string; depthOfField: string; description: string }
export type CameraControl = {
  enabled: boolean
  camera: CameraId
  lens: LensId
  focalLength: FocalLength
  aperture: Aperture
}

const PROMPT_PREFIX =
  'the following parameters describe the virtual camera, lens, and exposure used to render this image — they are camera direction, NOT objects to add inside the frame, do not add any physical camera, lens, tripod, viewfinder, or photography equipment into the image'
const PROMPT_SUFFIX =
  'Keep the described subjects and composition; do not replace them with camera equipment or add extra objects.'

export function defaultCameraControl(): CameraControl {
  return {
    enabled: false,
    camera: 'panavision_dxl2',
    lens: 'arri_signature_prime',
    focalLength: 50,
    aperture: 4,
  }
}

export function cameraProfile(control: Pick<CameraControl, 'camera'>): CameraProfile {
  return CAMERA_PROFILES.find((profile) => profile.id === control.camera) ?? CAMERA_PROFILES[0]
}

export function lensProfile(control: Pick<CameraControl, 'lens'>): LensProfile {
  return LENS_PROFILES.find((profile) => profile.id === control.lens) ?? LENS_PROFILES[0]
}

function isFocalLength(value: number): value is FocalLength {
  return (FOCAL_LENGTHS as readonly number[]).includes(value)
}

function isAperture(value: number): value is Aperture {
  return (APERTURES as readonly number[]).includes(value)
}

export function focalLengthMeta(value: number): FocalLengthMeta | undefined {
  if (!isFocalLength(value)) return undefined
  return { value, ...FOCAL_TEXT[value] }
}

export function apertureMeta(value: number): ApertureMeta | undefined {
  if (!isAperture(value)) return undefined
  return { value, ...APERTURE_TEXT[value] }
}

function stepIndex(current: number, length: number, direction: number): number {
  const next = current + (direction < 0 ? -1 : 1)
  return Math.min(length - 1, Math.max(0, next))
}

function stepValue<T>(list: readonly T[], current: T, direction: number): T | undefined {
  const index = list.indexOf(current)
  return list[stepIndex(index < 0 ? 0 : index, list.length, direction)]
}

function cycleCamera(control: CameraControl, direction: number): CameraControl {
  const next = stepValue(CAMERA_IDS, control.camera, direction)
  return next === undefined ? control : { ...control, camera: next }
}

function cycleLens(control: CameraControl, direction: number): CameraControl {
  const next = stepValue(LENS_IDS, control.lens, direction)
  return next === undefined ? control : { ...control, lens: next }
}

function cycleFocalLength(control: CameraControl, direction: number): CameraControl {
  const next = stepValue(FOCAL_LENGTHS, control.focalLength, direction)
  return next === undefined ? control : { ...control, focalLength: next }
}

function cycleAperture(control: CameraControl, direction: number): CameraControl {
  const next = stepValue(APERTURES, control.aperture, direction)
  return next === undefined ? control : { ...control, aperture: next }
}

export function cycleCameraControl(
  control: CameraControl,
  field: CameraField,
  direction: number,
): CameraControl {
  switch (field) {
    case 'camera':
      return cycleCamera(control, direction)
    case 'lens':
      return cycleLens(control, direction)
    case 'focalLength':
      return cycleFocalLength(control, direction)
    default:
      return cycleAperture(control, direction)
  }
}

export function setCameraEnabled(control: CameraControl, enabled: boolean): CameraControl {
  return { ...control, enabled }
}

export function parseCameraControl(value: unknown): ParseResult<CameraControl> {
  if (!isRecord(value) || !hasExactKeys(value, ['enabled', 'camera', 'lens', 'focalLength', 'aperture'])) {
    return { ok: false, reason: '摄像机参数必须包含 enabled、camera、lens、focalLength、aperture' }
  }
  if (typeof value.enabled !== 'boolean') {
    return { ok: false, reason: 'enabled 必须是布尔值' }
  }
  const camera = CAMERA_PROFILES.find((profile) => profile.id === value.camera)
  if (camera === undefined) return { ok: false, reason: 'camera 不在允许的机型列表中' }
  const lens = LENS_PROFILES.find((profile) => profile.id === value.lens)
  if (lens === undefined) return { ok: false, reason: 'lens 不在允许的镜头列表中' }
  if (typeof value.focalLength !== 'number' || !isFocalLength(value.focalLength)) {
    return { ok: false, reason: 'focalLength 不在允许的焦距列表中' }
  }
  if (typeof value.aperture !== 'number' || !isAperture(value.aperture)) {
    return { ok: false, reason: 'aperture 不在允许的光圈列表中' }
  }
  return {
    ok: true,
    value: {
      enabled: value.enabled,
      camera: camera.id,
      lens: lens.id,
      focalLength: value.focalLength,
      aperture: value.aperture,
    },
  }
}

export function applyCameraPrompt(prompt: string, control?: CameraControl): string {
  if (control?.enabled !== true) return prompt
  const camera = cameraProfile(control)
  const lens = lensProfile(control)
  const focal = focalLengthMeta(control.focalLength)
  const aperture = apertureMeta(control.aperture)
  const parts = [
    PROMPT_PREFIX,
    camera.prompt,
    lens.prompt,
    focal === undefined
      ? `${control.focalLength}mm focal length`
      : `${focal.value}mm ${focal.classification}, ${focal.perspective}`,
    aperture === undefined
      ? `f/${control.aperture} aperture`
      : `f/${aperture.value}, ${aperture.depthOfField}, ${aperture.description}`,
    PROMPT_SUFFIX,
    `[camera body: ${camera.tag} · lens: ${lens.tag} · focal: ${control.focalLength}mm · aperture: f/${control.aperture}]`,
  ]
  const cameraPrompt = parts.join(' ')
  return prompt.length > 0 ? `${prompt}, ${cameraPrompt}` : cameraPrompt
}
