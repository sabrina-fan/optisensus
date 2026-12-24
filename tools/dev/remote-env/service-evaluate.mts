import type { EvalSink, HttpProbe, RemoteEntryObservation } from './types.mts'
import { stepFrame11, stepIdentity, stepPrivateEntry, stepStorage } from './steps.mts'

function probeText(probe: HttpProbe | null | undefined): string {
  if (probe === null || probe === undefined) return '未执行'
  if (probe.error !== null) return `请求失败（${probe.error}）`
  const code = typeof probe.body?.code === 'string' ? `，code=${probe.body.code}` : ''
  return `HTTP ${probe.status}${code}`
}

function evaluateHealth(obs: RemoteEntryObservation, sink: EvalSink): void {
  const probe = obs.base.health
  const ok = probe?.error === null && probe?.status === 200 && probe.body?.status === 'ok'
  if (ok) {
    sink.add('service.health', 'pass', 'GET /health 返回 200 且 status=ok')
    return
  }
  const detail = `GET /health 未通过：${probeText(probe)}`
  sink.add('service.health', 'fail', detail)
  sink.block('HEALTH_CHECK_FAILED', detail, stepPrivateEntry())
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function acceptedVersionBody(probe: HttpProbe | null | undefined): Record<string, unknown> | null {
  if (probe === null || probe === undefined) return null
  if (probe.error !== null) return null
  if (probe.status !== 200) return null
  const body = probe.body
  if (body === null) return null
  if (body.service !== 'platform-api') return null
  if (!nonEmptyString(body.version)) return null
  if (!nonEmptyString(body.commit)) return null
  return body
}

function evaluateVersion(obs: RemoteEntryObservation, sink: EvalSink): void {
  const probe = obs.base.version
  const body = acceptedVersionBody(probe)
  if (body !== null) {
    const commit = String(body.commit).slice(0, 12)
    const release = typeof body.releaseId === 'string' ? body.releaseId : 'n/a'
    sink.add(
      'service.version',
      'pass',
      `GET /version 返回 service=platform-api，version=${String(body.version)}，commit=${commit}，releaseId=${release}`,
    )
    return
  }
  const detail = `GET /version 未通过：${probeText(probe)}（需 service=platform-api 且 version、commit 非空）`
  sink.add('service.version', 'fail', detail)
  sink.block('VERSION_CHECK_FAILED', detail, stepPrivateEntry())
}

function acceptedReadyBody(
  probe: HttpProbe | null | undefined,
  traceId: string,
): Record<string, unknown> | null {
  if (probe === null || probe === undefined) return null
  if (probe.error !== null) return null
  if (probe.status !== 200) return null
  const body = probe.body
  if (body === null) return null
  if (body.status !== 'ready') return null
  if (body.workerReady !== true) return null
  if (body.traceId !== traceId) return null
  return body
}

function workerReadyText(body: Record<string, unknown> | null): string {
  const value = body === null ? null : body.workerReady
  return typeof value === 'boolean' ? String(value) : '未返回'
}

function readyFailureDetail(probe: HttpProbe | null | undefined, traceId: string): string {
  const body = probe === null || probe === undefined ? null : probe.body
  const traceEcho = body !== null && body.traceId === traceId
  return `GET /ready 未通过：${probeText(probe)}（workerReady=${workerReadyText(body)}，traceEcho=${String(traceEcho)}）`
}

function evaluateReady(obs: RemoteEntryObservation, sink: EvalSink): void {
  const probe = obs.base.ready
  if (acceptedReadyBody(probe, obs.base.traceId) !== null) {
    sink.add(
      'service.ready',
      'pass',
      'GET /ready 返回 200，status=ready、workerReady=true 且 traceId 回显一致',
    )
    return
  }
  const detail = readyFailureDetail(probe, obs.base.traceId)
  sink.add('service.ready', 'fail', detail)
  sink.block('READINESS_CHECK_FAILED', detail, stepPrivateEntry())
}

function identityFailure(probe: HttpProbe | null | undefined): { code: string; detail: string } | null {
  if (probe === null || probe === undefined) {
    return {
      code: 'SERVICE_AUTH_OPEN',
      detail: `GET /v1/identity/probe 返回 ${probeText(probe)}，未出现预期的 401/403`,
    }
  }
  if (probe.error !== null) {
    return {
      code: 'IDENTITY_PROBE_FAILED',
      detail: `未认证探针 GET /v1/identity/probe 请求失败：${probe.error}`,
    }
  }
  if (probe.status === 401 || probe.status === 403) return null
  if (probe.status === 503 && probe.body?.code === 'SERVICE_AUTH_NOT_CONFIGURED') {
    return {
      code: 'SERVICE_AUTH_NOT_CONFIGURED',
      detail: 'GET /v1/identity/probe 返回 503 SERVICE_AUTH_NOT_CONFIGURED（服务身份验证未配置）',
    }
  }
  if (probe.status === 200) {
    return {
      code: 'SERVICE_AUTH_OPEN',
      detail: '未携带凭据访问 GET /v1/identity/probe 返回 200，匿名访问未被拒绝',
    }
  }
  return {
    code: 'SERVICE_AUTH_OPEN',
    detail: `GET /v1/identity/probe 返回 ${probeText(probe)}，未出现预期的 401/403`,
  }
}

function evaluateIdentityProbe(obs: RemoteEntryObservation, sink: EvalSink): void {
  const probe = obs.base.identityProbe
  const failure = identityFailure(probe)
  if (failure === null) {
    const status = probe?.status ?? 0
    sink.add(
      'service.auth_rejection',
      'pass',
      `未携带凭据访问 GET /v1/identity/probe 返回 ${status}，匿名访问被拒绝`,
    )
    return
  }
  sink.add('service.auth_rejection', 'fail', failure.detail)
  sink.block(failure.code, failure.detail, stepPrivateEntry())
}

export function evaluateServiceProbe(obs: RemoteEntryObservation, sink: EvalSink): void {
  if (!obs.base.attempted) {
    sink.add('service.readonly', 'blocked', '未执行平台 API 只读检查：缺少可用的私网 HTTPS 基地址')
    sink.block(
      'SERVICE_NOT_VERIFIED',
      '未验证 /health、/version、/ready 与匿名访问拒绝（缺少可用私网 HTTPS 入口）',
      stepPrivateEntry(),
    )
    return
  }
  evaluateHealth(obs, sink)
  evaluateVersion(obs, sink)
  evaluateReady(obs, sink)
  evaluateIdentityProbe(obs, sink)
}

function evaluateIdentityAcceptance(obs: RemoteEntryObservation, sink: EvalSink): void {
  if (obs.acceptance.identityVerified) {
    sink.add(
      'acceptance.identity',
      'pass',
      '已由授权流程验证测试服务身份、授权与跨应用隔离（本脚本不读取凭据）',
    )
    return
  }
  sink.add('acceptance.identity', 'blocked', '未验证：只读脚本不读取服务身份凭据或令牌')
  sink.block('TEST_IDENTITY_PENDING', '尚未用独立测试服务身份验证授权、跨应用隔离与 403 场景', stepIdentity())
}

function evaluateStorageAcceptance(obs: RemoteEntryObservation, sink: EvalSink): void {
  if (obs.acceptance.storageVerified) {
    sink.add(
      'acceptance.cos_storage',
      'pass',
      '已验证真实 COS 限额测试存储、预签名与清理（本脚本不读取凭据）',
    )
    return
  }
  sink.add(
    'acceptance.cos_storage',
    'blocked',
    '未验证：真实 COS 测试桶/前缀、预签名与清理未检查（当前仅本机模拟 BASE-008）',
  )
  sink.block('COS_TEST_STORAGE_PENDING', '真实 COS 测试存储与限额尚未验证', stepStorage())
}

function evaluateFrameAcceptance(obs: RemoteEntryObservation, sink: EvalSink): void {
  if (obs.acceptance.frame11Verified) {
    sink.add('acceptance.frame11', 'pass', '已具备取帧第 11 票所需的真实联调环境记录')
    return
  }
  sink.add(
    'acceptance.frame11',
    'blocked',
    '未满足：取帧第 11 票需要真实联调环境记录（私网 HTTPS、测试身份与真实存储）',
  )
  sink.block(
    'FRAME_11_REAL_ENV_PENDING',
    '取帧第 11 票真实联调环境记录缺失，仅可保留本地模拟结论',
    stepFrame11(),
  )
}

export function evaluateAcceptance(obs: RemoteEntryObservation, sink: EvalSink): void {
  evaluateIdentityAcceptance(obs, sink)
  evaluateStorageAcceptance(obs, sink)
  evaluateFrameAcceptance(obs, sink)
}
