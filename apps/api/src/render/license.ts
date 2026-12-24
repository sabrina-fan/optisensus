import { renderFail } from './errors.ts'

export type RenderEngineId = 'ffmpeg' | 'chromium-static' | 'remotion'

export const RENDER_ENGINES: readonly RenderEngineId[] = ['ffmpeg', 'chromium-static', 'remotion']

type EngineApproval = {
  approved: boolean
  basis: string
  evidenceRef: string
  approvedVersion?: string
  telemetry?: 'not-required' | 'required' | 'unresolved'
}

export type RenderApprovals = Readonly<Record<RenderEngineId, EngineApproval>>

export type EngineAccess = {
  engine: RenderEngineId
  license: {
    approved: boolean
    state: 'approved' | 'blocked'
    basis: string
    evidenceRef: string
    approvedVersion?: string
    telemetry?: 'not-required' | 'required' | 'unresolved'
  }
  runtime: {
    implemented: boolean
    available: boolean
    executable: boolean
    executed: false
  }
  blockedCode?: RenderErrorCode
  blockedReason?: string
}

type RenderErrorCode = 'RENDER_LICENSE_BLOCKED' | 'RENDER_ENGINE_UNAVAILABLE'

const REMOTION_BLOCKED_BASIS =
  'ENG-RIGHTS：Remotion 4.0.484 自动化渲染尚未获书面放行；需确认免费资格或 Company License、遥测/用量义务、锁定构建与无网沙箱验证'

function defaultApprovals(): RenderApprovals {
  return {
    ffmpeg: {
      approved: true,
      basis: 'FFmpeg/FFprobe 固定参数转码与成片规格校验（本机合成输入）',
      evidenceRef: 'MP-007',
      telemetry: 'not-required',
    },
    'chromium-static': {
      approved: true,
      basis: '受控静态模板 + 无头 Chromium 逐帧截图与 FFmpeg 编码；不使用 Remotion',
      evidenceRef: 'MP-007',
      telemetry: 'not-required',
    },
    remotion: {
      approved: false,
      basis: REMOTION_BLOCKED_BASIS,
      evidenceRef: 'ENG-RIGHTS#04',
      telemetry: 'unresolved',
    },
  }
}

export function defaultRenderApprovals(): RenderApprovals {
  return defaultApprovals()
}

function runtimeImplemented(engine: RenderEngineId): boolean {
  return engine === 'ffmpeg' || engine === 'chromium-static'
}

function blockedReasonOf(
  engine: RenderEngineId,
  approval: EngineApproval,
  implemented: boolean,
): {
  code?: RenderErrorCode
  reason?: string
} {
  if (!approval.approved) {
    return {
      code: 'RENDER_LICENSE_BLOCKED',
      reason: `${engine} 未获许可放行：${approval.basis}`,
    }
  }
  if (!implemented) {
    return {
      code: 'RENDER_ENGINE_UNAVAILABLE',
      reason: `${engine} 运行时未接入且禁止运行；许可门禁通过不等于可执行`,
    }
  }
  return {}
}

export function resolveEngineAccess(engine: RenderEngineId, approvals: RenderApprovals): EngineAccess {
  const approval = approvals[engine]
  const implemented = runtimeImplemented(engine)
  const blocked = blockedReasonOf(engine, approval, implemented)
  const executable = approval.approved && implemented
  return {
    engine,
    license: {
      approved: approval.approved,
      state: approval.approved ? 'approved' : 'blocked',
      basis: approval.basis,
      evidenceRef: approval.evidenceRef,
      ...(approval.approvedVersion === undefined ? {} : { approvedVersion: approval.approvedVersion }),
      ...(approval.telemetry === undefined ? {} : { telemetry: approval.telemetry }),
    },
    runtime: {
      implemented,
      available: implemented,
      executable,
      executed: false,
    },
    ...(blocked.code === undefined ? {} : { blockedCode: blocked.code }),
    ...(blocked.reason === undefined ? {} : { blockedReason: blocked.reason }),
  }
}

export function listEngineAccess(approvals: RenderApprovals): EngineAccess[] {
  return RENDER_ENGINES.map((engine) => resolveEngineAccess(engine, approvals))
}

export function requireEngineExecutable(engine: RenderEngineId, approvals: RenderApprovals): EngineAccess {
  const access = resolveEngineAccess(engine, approvals)
  if (access.blockedCode === 'RENDER_LICENSE_BLOCKED') {
    renderFail(
      'RENDER_LICENSE_BLOCKED',
      `${engine} 许可未放行，禁止执行：${access.license.basis}`,
      `${access.engine}:${access.license.evidenceRef}:license-blocked`,
    )
  }
  if (!access.runtime.executable) {
    renderFail(
      'RENDER_ENGINE_UNAVAILABLE',
      `${engine} 运行时不可用，禁止执行`,
      `${access.engine}:runtime-unavailable`,
    )
  }
  return access
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const APPROVAL_KEYS: readonly string[] = ['approved', 'basis', 'evidenceRef', 'approvedVersion', 'telemetry']
const TELEMETRY_VALUES: readonly unknown[] = ['not-required', 'required', 'unresolved']

function assertApprovalShape(
  value: unknown,
  engine: RenderEngineId,
): asserts value is Record<string, unknown> {
  if (!isRecord(value)) renderFail('RENDER_APPROVAL_INVALID', `批准配置 ${engine} 必须为对象`)
  for (const key of Object.keys(value)) {
    if (!APPROVAL_KEYS.includes(key)) {
      renderFail('RENDER_APPROVAL_INVALID', `批准配置含未知字段 ${key}`)
    }
  }
}

function approvalStrings(
  value: Record<string, unknown>,
  engine: RenderEngineId,
  base: EngineApproval,
): { basis: string; evidenceRef: string } {
  const basis = value.basis === undefined ? base.basis : value.basis
  const evidenceRef = value.evidenceRef === undefined ? base.evidenceRef : value.evidenceRef
  if (typeof basis !== 'string' || basis.trim().length === 0) {
    renderFail('RENDER_APPROVAL_INVALID', `批准配置 ${engine}.basis 不能为空`)
  }
  if (typeof evidenceRef !== 'string' || evidenceRef.trim().length === 0) {
    renderFail('RENDER_APPROVAL_INVALID', `批准配置 ${engine}.evidenceRef 不能为空`)
  }
  return { basis, evidenceRef }
}

function approvalVersion(value: unknown, engine: RenderEngineId): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') {
    renderFail('RENDER_APPROVAL_INVALID', `批准配置 ${engine}.approvedVersion 不合法`)
  }
  return value
}

function approvalTelemetry(value: unknown, engine: RenderEngineId): EngineApproval['telemetry'] {
  if (value === undefined) return undefined
  if (!TELEMETRY_VALUES.includes(value)) {
    renderFail('RENDER_APPROVAL_INVALID', `批准配置 ${engine}.telemetry 不合法`)
  }
  return value as EngineApproval['telemetry']
}

function parseApproval(value: unknown, engine: RenderEngineId): EngineApproval {
  const base = defaultApprovals()[engine]
  assertApprovalShape(value, engine)
  if (typeof value.approved !== 'boolean') {
    renderFail('RENDER_APPROVAL_INVALID', `批准配置 ${engine}.approved 必须为布尔值`)
  }
  const { basis, evidenceRef } = approvalStrings(value, engine, base)
  const approvedVersion = approvalVersion(value.approvedVersion, engine)
  const telemetry = approvalTelemetry(value.telemetry, engine)
  return {
    approved: value.approved,
    basis,
    evidenceRef,
    ...(approvedVersion === undefined ? {} : { approvedVersion }),
    ...(telemetry === undefined ? {} : { telemetry }),
  }
}

export function parseRenderApprovals(raw: string | undefined): RenderApprovals {
  if (raw === undefined || raw.trim().length === 0) return defaultRenderApprovals()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return renderFail('RENDER_APPROVAL_INVALID', '批准配置不是合法 JSON')
  }
  if (!isRecord(parsed)) return renderFail('RENDER_APPROVAL_INVALID', '批准配置必须为对象')
  const defaults = defaultApprovals()
  const result: Partial<Record<RenderEngineId, EngineApproval>> = { ...defaults }
  for (const [key, value] of Object.entries(parsed)) {
    if (!(RENDER_ENGINES as readonly string[]).includes(key)) {
      renderFail('RENDER_APPROVAL_INVALID', `批准配置含未知引擎 ${key}`)
    }
    result[key as RenderEngineId] = parseApproval(value, key as RenderEngineId)
  }
  return result as RenderApprovals
}
