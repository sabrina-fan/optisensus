import { expect, test } from 'vitest'
import { SYNTHETIC_TRACE_ID } from './base-probe.mts'
import { evaluateRemoteEntry } from './evaluate.mts'
import { blockedObservation, SYNTH, syntheticSsh, syntheticTls } from './fixtures.mts'
import { emptySshObservation } from './ssh-observe.mts'

function blockerCodes(report: ReturnType<typeof evaluateRemoteEntry>): string[] {
  return report.blockers.map((item) => item.code)
}

test('公网 IP 不一致、缺私网 HTTPS、身份与跨机记录缺口标为阻断，本地 COS 模拟不阻断', () => {
  const report = evaluateRemoteEntry(blockedObservation())
  expect(report.status).toBe('blocked')
  const codes = blockerCodes(report)
  for (const code of [
    'BASE_URL_MISSING',
    'PUBLIC_IP_MISMATCH',
    'PRIVATE_HTTPS_NOT_CONFIGURED',
    'SERVICE_NOT_VERIFIED',
    'TEST_IDENTITY_PENDING',
    'FRAME_11_REAL_ENV_PENDING',
  ]) {
    expect(codes).toContain(code)
  }
  expect(codes).not.toContain('COS_TEST_STORAGE_PENDING')
  const storage = report.checks.find((item) => item.id === 'acceptance.cos_storage')
  expect(storage?.status).toBe('warn')
  expect(storage?.detail).toContain('本轮无真实 COS 测试环境')
  expect(storage?.detail).toContain('本地 COS 文件系统模拟器')
  const correspondence = report.checks.find((item) => item.id === 'public_ip.correspondence')
  expect(correspondence?.status).toBe('fail')
  expect(correspondence?.detail).toContain(SYNTH.serverIp)
  expect(correspondence?.detail).toContain(SYNTH.deviceIp)
  expect(new Set(report.minimalSteps).size).toBe(report.minimalSteps.length)
  expect(report.minimalSteps.join('\n')).toContain('确认联调主机')
})

test('未启用只读 SSH 时标记未执行且不冒充公网核对通过', () => {
  const observation = blockedObservation()
  observation.ssh = emptySshObservation(`root@${SYNTH.deviceIp}`, false)
  const report = evaluateRemoteEntry(observation)
  const codes = blockerCodes(report)
  expect(codes).toContain('SSH_NOT_ATTEMPTED')
  expect(codes).toContain('PUBLIC_IP_UNVERIFIED')
  expect(codes).not.toContain('PUBLIC_IP_MISMATCH')
  expect(report.checks.find((item) => item.id === 'host.identity')?.status).toBe('blocked')
})

test('私网 HTTPS 入口不可用且服务探针失败时逐项阻断', () => {
  const observation = blockedObservation()
  observation.env = {
    envFile: '/tmp/synthetic.env',
    serverIp: SYNTH.serverIp,
    serverIpValid: true,
    baseUrl: `https://${SYNTH.baseHost}`,
    baseUrlHost: SYNTH.baseHost,
    baseUrlProblem: null,
  }
  observation.tls = [
    syntheticTls(SYNTH.deviceIp, SYNTH.dnsName, false),
    syntheticTls(SYNTH.baseHost, SYNTH.baseHost, false),
  ]
  observation.base = {
    attempted: true,
    baseUrlHost: SYNTH.baseHost,
    traceId: SYNTHETIC_TRACE_ID,
    health: { status: 0, body: null, error: 'ECONNREFUSED' },
    version: { status: 0, body: null, error: 'ECONNREFUSED' },
    ready: { status: 0, body: null, error: 'ECONNREFUSED' },
    identityProbe: { status: 0, body: null, error: 'ECONNREFUSED' },
  }
  const codes = blockerCodes(evaluateRemoteEntry(observation))
  for (const code of [
    'PRIVATE_HTTPS_FAILED',
    'HEALTH_CHECK_FAILED',
    'VERSION_CHECK_FAILED',
    'READINESS_CHECK_FAILED',
    'IDENTITY_PROBE_FAILED',
  ]) {
    expect(codes).toContain(code)
  }
})

test('报告对错误文本中的凭据与令牌脱敏', () => {
  const observation = blockedObservation()
  observation.ssh = syntheticSsh({
    available: false,
    error:
      'connect https://synthetic-user:synthetic-secret-pass@example.test?token=synthetic-secret-token failed',
  })
  const text = JSON.stringify(evaluateRemoteEntry(observation))
  expect(text).not.toContain('synthetic-secret-pass')
  expect(text).not.toContain('synthetic-secret-token')
})
