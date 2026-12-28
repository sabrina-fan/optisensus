import type { JmParsed, JmParseFailure } from './values.ts'
import { checkAllowed, failure, recordOf } from './values.ts'

function invalid(tampered = false): JmParseFailure {
  return failure(tampered, 'INVALID_JM_INPUT', '请求参数不合法')
}

export const JM_COMPOSITION_FORMAT = {
  width: 720,
  height: 1280,
  fps: 24,
  videoCodec: 'h264',
  pixelFormat: 'yuv420p',
  audioCodec: 'aac',
  audioChannels: 1,
  audioSampleRate: 44100,
} as const

export function compositionFormat(firstWidth: number) {
  if (firstWidth >= JM_COMPOSITION_FORMAT.width) return JM_COMPOSITION_FORMAT
  return { ...JM_COMPOSITION_FORMAT, width: 480, height: 854 }
}

export type JmComposeInput = {
  expectedVersion: number
  watermarkErase: false
} & (
  | { licenseAuthorized: true }
  | { licenseAuthorized: false; watermarkMode: 'preserve'; materialAuthorized: true }
)

export type JmFinalReadGrantInput = { purpose: 'preview' | 'transfer' }

export type JmCompositionPolicyView = {
  composition: {
    width: number
    height: number
    fps: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  billing: { submitsToJimeng: boolean; consumesCredits: boolean; note: string }
  license: {
    provider: string
    officialWatermarkFreeRequired: boolean
    preserveOriginalAllowed: true
    watermarkEraseDefault: boolean
    watermarkEraseEnabled: boolean
    note: string
  }
  limitations: string[]
}

export function compositionPolicyView(firstWidth?: number): JmCompositionPolicyView {
  return {
    composition: { ...compositionFormat(firstWidth ?? JM_COMPOSITION_FORMAT.width) },
    billing: {
      submitsToJimeng: false,
      consumesCredits: false,
      note: '本地服务端合成，不提交即梦、不消耗积分',
    },
    license: {
      provider: 'jimeng',
      officialWatermarkFreeRequired: true,
      preserveOriginalAllowed: true,
      watermarkEraseDefault: false,
      watermarkEraseEnabled: false,
      note: '有素材使用授权即可原样合成，保留渠道标识。仅声明官方无水印时需相应权益。默认不启用且不支持 delogo 擦除水印。',
    },
    limitations: [
      '按段落顺序逐段拼接当前生效的分段视频',
      '首段视频宽度达到 720 像素时输出 720×1280，否则输出 480×854。两档均为 24fps、H.264 yuv420p 视频与 AAC 单声道 44.1kHz 音轨',
      '片段须包含可解码的视频与音轨，未通过复核或合成失败不会替换当前成片',
      '每次合成保留历史版本，并记录成片来源的片段版本',
    ],
  }
}

function composeShape(record: Record<string, unknown>): JmParsed<null> {
  const shape = checkAllowed(record, [
    'expectedVersion',
    'licenseAuthorized',
    'watermarkErase',
    'watermarkMode',
    'materialAuthorized',
  ])
  if (!shape.ok) return invalid(shape.tampered)
  const expectedVersion = record.expectedVersion
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    return invalid()
  }
  if (typeof record.licenseAuthorized !== 'boolean') return invalid()
  if (record.watermarkErase !== undefined && typeof record.watermarkErase !== 'boolean') {
    return invalid()
  }
  return { ok: true, value: null }
}

export function parseComposeBody(body: unknown): JmParsed<JmComposeInput> {
  const record = recordOf(body)
  if (!record) return invalid()
  const shape = composeShape(record)
  if (!shape.ok) return shape
  if (record.watermarkErase === true) {
    return failure(false, 'JM_WATERMARK_ERASE_FORBIDDEN', '默认不启用 delogo 擦除水印')
  }
  if (record.watermarkMode !== undefined || record.materialAuthorized !== undefined) {
    if (record.watermarkMode !== 'preserve' || record.licenseAuthorized !== false) return invalid()
    if (record.materialAuthorized !== true) {
      return failure(false, 'JM_MATERIAL_LICENSE_REQUIRED', '请确认有权使用当前片段进行合成')
    }
    return {
      ok: true,
      value: {
        expectedVersion: record.expectedVersion as number,
        licenseAuthorized: false,
        watermarkMode: 'preserve',
        materialAuthorized: true,
        watermarkErase: false,
      },
    }
  }
  if (record.licenseAuthorized !== true) {
    return failure(false, 'JM_WATERMARK_LICENSE_REQUIRED', '请先确认使用官方无水印授权的即梦产物')
  }
  return {
    ok: true,
    value: {
      expectedVersion: record.expectedVersion as number,
      licenseAuthorized: true,
      watermarkErase: false,
    },
  }
}

function readGrantPurpose(value: unknown): 'preview' | 'transfer' | null {
  if (value === undefined || value === 'preview') return 'preview'
  if (value === 'transfer') return 'transfer'
  return null
}

export function parseFinalReadGrantBody(body: unknown): JmParsed<JmFinalReadGrantInput> {
  if (body === undefined) return { ok: true, value: { purpose: 'preview' } }
  const record = recordOf(body)
  if (!record) return invalid()
  const shape = checkAllowed(record, ['purpose'])
  if (!shape.ok) return invalid(shape.tampered)
  const purpose = readGrantPurpose(record.purpose)
  if (purpose === null) return invalid()
  return { ok: true, value: { purpose } }
}
