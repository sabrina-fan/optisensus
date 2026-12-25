import { PopostError } from './errors.ts'
import type { PopostEngineId } from './types.ts'

export type PopostEnv = Readonly<Record<string, string | undefined>>

export const POPOST_APPROVAL_ENV = 'OPTISENSUS_POPOST_APPROVAL'
export const POPOST_ENGINES: readonly { id: PopostEngineId; label: string }[] = [
  { id: 'self', label: '自研场景引擎（对外多租户默认）' },
  { id: 'internal-popost', label: 'Popost 内部许可适配（仅单组织内部）' },
]

export const SELF_LICENSE_NOTICE =
  '自研洁净室场景渲染与打包引擎，不含 Popost 代码、组件或专有服务，可用于对外多租户。'
export const INTERNAL_LICENSE_NOTICE =
  'Popost 名称与版权归其权利人所有；本适配为洁净室兼容实现，不含应用源代码或专有组件，' +
  '仅限单组织内部验证使用；对外托管、多租户或再分发须另行取得书面授权。'
const SELF_BASIS = '自研洁净室场景渲染引擎，不引入未获许可的外部专有引擎依赖'
const INTERNAL_BLOCKED_BASIS = 'Popost 仅限单组织内部使用，需独立许可批准放行'
const INTERNAL_EVIDENCE = 'ENG-RIGHTS#popost'

export type PopostInternalApproval = {
  approved: boolean
  basis: string
  evidenceRef: string
  approvedVersion?: string
  singleOrganization: boolean
  internalOnly: boolean
  licenseNotice: string
}

export type PopostApprovals = Readonly<Record<PopostEngineId, PopostInternalApproval>>

export type PopostEngineAccess = {
  engine: PopostEngineId
  label: string
  license: {
    approved: boolean
    state: 'approved' | 'blocked'
    internalOnly: boolean
    basis: string
    evidenceRef: string
    approvedVersion?: string
    licenseNotice: string
  }
  runtime: { available: boolean }
}

export type PopostEngineNotice = {
  compatibility: string
  implementation: string
  licenseNotice: string
  internalUseOnly: boolean
}

type RecordValue = Record<string, unknown>

const APPROVAL_KEYS = [
  'approved',
  'basis',
  'evidenceRef',
  'approvedVersion',
  'singleOrganization',
  'internalOnly',
  'licenseNotice',
] as const

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textField(value: unknown, fallback: string): string | undefined {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || value.trim().length === 0) return undefined
  return value.trim()
}

function blockedInternal(reason: string): PopostInternalApproval {
  return {
    approved: false,
    basis: reason,
    evidenceRef: INTERNAL_EVIDENCE,
    singleOrganization: true,
    internalOnly: true,
    licenseNotice: INTERNAL_LICENSE_NOTICE,
  }
}

function defaultInternal(): PopostInternalApproval {
  return blockedInternal(INTERNAL_BLOCKED_BASIS)
}

function hasOnlyApprovalKeys(value: Record<string, unknown>): boolean {
  return Object.keys(value).every((key) => (APPROVAL_KEYS as readonly string[]).includes(key))
}

function approvalDetailsOf(value: Record<string, unknown>) {
  const basis = textField(value.basis, '')
  const evidenceRef = textField(value.evidenceRef, '')
  const licenseNotice = textField(value.licenseNotice, INTERNAL_LICENSE_NOTICE)
  if (basis === undefined || evidenceRef === undefined || licenseNotice === undefined) {
    return undefined
  }
  return { basis, evidenceRef, licenseNotice }
}

function approvedVersionOf(value: unknown): { ok: true; version?: string } | { ok: false } {
  if (value === undefined) return { ok: true }
  if (typeof value !== 'string') return { ok: false }
  return value.length > 0 ? { ok: true, version: value } : { ok: true }
}

function parseInternalValue(value: unknown): PopostInternalApproval {
  if (!isRecord(value)) return blockedInternal('批准配置必须为对象，已按未获许可阻断')
  if (!hasOnlyApprovalKeys(value)) {
    return blockedInternal('批准配置含未知字段，已按未获许可阻断')
  }
  if (typeof value.approved !== 'boolean') return blockedInternal('批准配置缺少 approved 布尔值')
  if (!value.approved) return defaultInternal()
  const details = approvalDetailsOf(value)
  if (details === undefined) return blockedInternal('批准配置说明不完整，已按未获许可阻断')
  const version = approvedVersionOf(value.approvedVersion)
  if (!version.ok) return blockedInternal('批准版本字段不合法')
  if (value.singleOrganization !== true || value.internalOnly !== true) {
    return blockedInternal('仅允许单组织内部使用，当前批准配置超出许可范围')
  }
  return {
    approved: true,
    ...details,
    ...(version.version === undefined ? {} : { approvedVersion: version.version }),
    singleOrganization: true,
    internalOnly: true,
  }
}

function parseInternal(raw: string | undefined): PopostInternalApproval {
  if (raw === undefined || raw.trim().length === 0) return defaultInternal()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return blockedInternal('批准配置不是合法 JSON，已按未获许可阻断')
  }
  if (!isRecord(parsed)) return blockedInternal('批准配置必须为对象，已按未获许可阻断')
  const unknown = Object.keys(parsed).filter((key) => key !== 'internal-popost')
  if (unknown.length > 0) {
    return blockedInternal(`批准配置含未知引擎 ${unknown[0]}，已按未获许可阻断`)
  }
  if (!Object.hasOwn(parsed, 'internal-popost')) return defaultInternal()
  return parseInternalValue(parsed['internal-popost'])
}

function selfApproval(): PopostInternalApproval {
  return {
    approved: true,
    basis: SELF_BASIS,
    evidenceRef: 'IC-014',
    singleOrganization: false,
    internalOnly: false,
    licenseNotice: SELF_LICENSE_NOTICE,
  }
}

export function parsePopostApprovals(raw: string | undefined): PopostApprovals {
  return { self: selfApproval(), 'internal-popost': parseInternal(raw) }
}

function approvalsFromEnv(env: PopostEnv): PopostApprovals {
  return parsePopostApprovals(env[POPOST_APPROVAL_ENV])
}

function accessOf(
  engine: PopostEngineId,
  approval: PopostInternalApproval,
  label: string,
): PopostEngineAccess {
  const approved = approval.approved
  return {
    engine,
    label,
    license: {
      approved,
      state: approved ? 'approved' : 'blocked',
      internalOnly: approval.internalOnly && approval.singleOrganization,
      basis: approval.basis,
      evidenceRef: approval.evidenceRef,
      ...(approval.approvedVersion === undefined ? {} : { approvedVersion: approval.approvedVersion }),
      licenseNotice: approval.licenseNotice,
    },
    runtime: { available: approved },
  }
}

export function resolvePopostEngines(env: PopostEnv = process.env): PopostEngineAccess[] {
  const approvals = approvalsFromEnv(env)
  return POPOST_ENGINES.map((engine) => accessOf(engine.id, approvals[engine.id], engine.label))
}

export function requirePopostEngine(
  engine: PopostEngineId,
  env: PopostEnv = process.env,
): PopostEngineAccess {
  const access = resolvePopostEngines(env).find((entry) => entry.engine === engine)
  if (access === undefined || !access.license.approved) {
    const basis = access?.license.basis ?? '许可未放行'
    throw new PopostError('POPOST_LICENSE_BLOCKED', `渲染引擎 ${engine} 未获许可放行：${basis}`)
  }
  return access
}

export function engineNotice(engine: PopostEngineId, env: PopostEnv = process.env): PopostEngineNotice {
  if (engine === 'self') {
    return {
      compatibility: 'popost scene workflow compatible (clean-room)',
      implementation: 'self-hosted clean-room scene engine',
      licenseNotice: SELF_LICENSE_NOTICE,
      internalUseOnly: false,
    }
  }
  const approvals = approvalsFromEnv(env)
  const approval = approvals['internal-popost']
  return {
    compatibility: 'Popost desktop scene workflow (clean-room adapter)',
    implementation: 'clean-room internal Popost-compatible adapter',
    licenseNotice: approval.licenseNotice,
    internalUseOnly: true,
  }
}
