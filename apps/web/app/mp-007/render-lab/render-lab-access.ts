import type { LabEngineId } from './recipe-scenarios.ts'

const LAB_ENGINE_ORDER: readonly LabEngineId[] = ['ffmpeg', 'chromium-static', 'remotion']

const LAB_ENGINE_META: Readonly<Record<LabEngineId, { label: string; detail: string }>> = {
  ffmpeg: { label: 'FFmpeg 固定转码', detail: '固定缩放、帧率、帧数与 AAC 48kHz 双声道' },
  'chromium-static': {
    label: 'Chromium 受控静态配方',
    detail: '固定卡片模板逐帧截图 + FFmpeg 编码，不使用 Remotion',
  },
  remotion: { label: 'Remotion 受控模板', detail: 'ENG-RIGHTS 尚未书面放行，运行时未接入' },
}

type LabApproval = {
  approved: boolean
  basis: string
  evidenceRef: string
  approvedVersion?: string
  telemetry?: 'not-required' | 'required' | 'unresolved'
}

export type LabApprovals = Readonly<Record<LabEngineId, LabApproval>>

export type LabEngineAccess = {
  engine: LabEngineId
  label: string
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
  blockedCode?: 'RENDER_LICENSE_BLOCKED' | 'RENDER_ENGINE_UNAVAILABLE'
  blockedReason?: string
}

const REMOTION_BLOCKED_BASIS =
  'ENG-RIGHTS：Remotion 4.0.484 自动化渲染尚未获书面放行；需确认免费资格或 Company License、遥测/用量义务、锁定构建与无网沙箱验证'

export function defaultLabApprovals(): LabApprovals {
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

export function injectedRemotionApprovals(): LabApprovals {
  const base = defaultLabApprovals()
  return {
    ...base,
    remotion: {
      approved: true,
      basis: '浏览器演示：假设已取得 Remotion 4.0.484 书面放行（不改变生产门禁与运行时）',
      evidenceRef: 'PREVIEW#remotion-approval',
      approvedVersion: '4.0.484',
      telemetry: 'not-required',
    },
  }
}

function runtimeImplemented(engine: LabEngineId): boolean {
  return engine === 'ffmpeg' || engine === 'chromium-static'
}

function blockedOf(engine: LabEngineId, approval: LabApproval, implemented: boolean) {
  if (!approval.approved) {
    return {
      code: 'RENDER_LICENSE_BLOCKED' as const,
      reason: `${engine} 未获许可放行：${approval.basis}`,
    }
  }
  if (!implemented) {
    return {
      code: 'RENDER_ENGINE_UNAVAILABLE' as const,
      reason: `${engine} 运行时未接入且禁止运行；许可门禁通过不等于可执行`,
    }
  }
  return { code: undefined, reason: undefined }
}

export function resolveLabEngineAccess(engine: LabEngineId, approvals: LabApprovals): LabEngineAccess {
  const approval = approvals[engine]
  const implemented = runtimeImplemented(engine)
  const blocked = blockedOf(engine, approval, implemented)
  const executable = approval.approved && implemented
  return {
    engine,
    label: LAB_ENGINE_META[engine].label,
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

export function listLabEngineAccess(approvals: LabApprovals): LabEngineAccess[] {
  return LAB_ENGINE_ORDER.map((engine) => resolveLabEngineAccess(engine, approvals))
}
