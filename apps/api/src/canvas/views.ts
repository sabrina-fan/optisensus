import type { CanvasCameraControl, CanvasNode, CanvasPanoramaView } from './types.ts'
import { assertKeys, booleanValue, failDocument, finiteNumber, plainRecord } from './validate.ts'

export const CAMERA_PROFILE_IDS = [
  'panavision_dxl2',
  'arri_alexa_mini_lf',
  'red_komodo_6k',
  'red_v_raptor_8k',
  'sony_venice_2',
  'sony_fx6',
  'blackmagic_ursa_12k',
  'canon_c500_mk2',
] as const

export const LENS_PROFILE_IDS = [
  'arri_signature_prime',
  'cooke_s7i',
  'zeiss_supreme_prime',
  'canon_sumire_prime',
  'anamorphic_cooke',
  'anamorphic_atlas',
  'vintage_leica_r',
  'macro_100mm',
] as const

export const CAMERA_FOCAL_LENGTHS = [14, 18, 24, 35, 40, 50, 65, 85, 100, 135, 200] as const
export const CAMERA_APERTURES = [1.2, 1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16] as const

const PANORAMA_PROJECTIONS = ['equirectangular'] as const

function allowedValue<T extends string | number>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value === 'string' || typeof value === 'number') {
    if ((allowed as readonly (string | number)[]).includes(value)) return value as T
  }
  return failDocument(`${label}不在允许范围内`)
}

function parseCameraControl(value: unknown): CanvasCameraControl {
  const record = plainRecord(value, '摄像机控制', failDocument)
  assertKeys(record, ['enabled', 'camera', 'lens', 'focalLength', 'aperture'], [], '摄像机控制', failDocument)
  return {
    enabled: booleanValue(record.enabled, '摄像机开关', failDocument),
    camera: allowedValue(record.camera, CAMERA_PROFILE_IDS, '相机'),
    lens: allowedValue(record.lens, LENS_PROFILE_IDS, '镜头'),
    focalLength: allowedValue(record.focalLength, CAMERA_FOCAL_LENGTHS, '焦距'),
    aperture: allowedValue(record.aperture, CAMERA_APERTURES, '光圈'),
  }
}

function rangedNumber(value: unknown, label: string, min: number, max: number): number {
  const number = finiteNumber(value, label, failDocument)
  if (number < min || number > max) failDocument(`${label}必须在 ${min}～${max} 之间`)
  return number
}

function parsePanoramaView(value: unknown): CanvasPanoramaView {
  const record = plainRecord(value, '全景视角', failDocument)
  assertKeys(record, ['yaw', 'pitch', 'fov'], [], '全景视角', failDocument)
  return {
    yaw: rangedNumber(record.yaw, '全景偏航角', -180, 180),
    pitch: rangedNumber(record.pitch, '全景俯仰角', -90, 90),
    fov: rangedNumber(record.fov, '全景观角', 25, 110),
  }
}

function validatePanoramaFields(node: CanvasNode): void {
  const view = node.metadata.panoramaView
  const projection = node.metadata.panoramaProjection
  if (view === undefined && projection === undefined) return
  if (node.type !== 'panorama') failDocument(`只有全景图节点可以设置全景视角：${node.id}`)
  if (view !== undefined) parsePanoramaView(view)
  if (projection !== undefined) {
    allowedValue(projection, PANORAMA_PROJECTIONS, '全景投影方式')
  }
}

export function validateNodePresentation(node: CanvasNode): void {
  if (node.metadata.cameraControl !== undefined) {
    parseCameraControl(node.metadata.cameraControl)
  }
  validatePanoramaFields(node)
}
