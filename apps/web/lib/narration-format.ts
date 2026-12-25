import {
  authorizationLabel,
  formatDateTime,
  unavailableReasonLabel,
  type ModelAuthorization,
  type ModelCapability,
} from './model-settings-model.ts'
import type { JmLibrary } from './narration-types.ts'

export function unitLabel(unit: string): string {
  if (unit === 'provider_fee_micros') return '供应商费用（微元）'
  if (unit === 'compute_ms') return '算力（毫秒）'
  return unit
}

export function formatAmount(value: number): string {
  const text = String(Math.trunc(value))
  return text.replace(/\B(?=(\d{3})+(?!\d))/gu, ',')
}

export function modelStatusText(model: ModelCapability): string {
  return model.available ? '可用' : unavailableReasonLabel(model.unavailableReason)
}

export function modelAuthorizationText(authorization: ModelAuthorization): string {
  const base = authorizationLabel(authorization)
  if (authorization.expiresAt === null) return base
  return `${base} · 到期 ${formatDateTime(authorization.expiresAt)}`
}

export function libraryOptionLabel(library: JmLibrary): string {
  const person = library.media.person?.fileName ?? '缺少人物'
  const voice = library.media.voice?.fileName ?? '缺少音色'
  const suffix = library.ready ? '' : '（未就绪）'
  return `${library.name} · 人物 ${person} / 音色 ${voice}${suffix}`
}

export function libraryAuthorizationText(library: JmLibrary): string {
  const scope =
    library.authorization.allowedProjects === 'all'
      ? '全部项目'
      : `${library.authorization.allowedProjects.length} 个项目`
  const external = library.authorization.externalTransmission ? '可外发' : '仅内用'
  const validUntil =
    library.authorization.validUntil === null
      ? '长期有效'
      : `有效期至 ${formatDateTime(library.authorization.validUntil)}`
  return `${scope} · ${external} · ${validUntil}`
}
