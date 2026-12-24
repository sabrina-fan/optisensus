import { expect, test } from 'vitest'
import { evaluateRemoteEntry } from './evaluate.mts'
import { readyObservation } from './fixtures.mts'

type Report = ReturnType<typeof evaluateRemoteEntry>

function statuses(report: Report): string[] {
  return report.checks.map((item) => item.status)
}

function blockerCodes(report: Report): string[] {
  return report.blockers.map((item) => item.code)
}

test('只读项与验收条件齐备时报告 ready 且无阻断', () => {
  const report = evaluateRemoteEntry(readyObservation())
  expect(report.status).toBe('ready')
  expect(report.blockers).toEqual([])
  expect(report.minimalSteps).toEqual([])
  expect(statuses(report).every((status) => status === 'pass' || status === 'warn')).toBe(true)
  for (const id of [
    'public_ip.correspondence',
    'host.identity',
    'host.ports',
    'host.resources',
    'private_https',
    'service.health',
    'service.version',
    'service.ready',
    'service.auth_rejection',
    'acceptance.frame11',
  ]) {
    expect(report.checks.find((item) => item.id === id)?.status).toBe('pass')
  }
})

test('未认证访问返回 200 时阻断鉴权边界', () => {
  const observation = readyObservation()
  observation.base.identityProbe = { status: 200, body: { status: 'ok' }, error: null }
  const report = evaluateRemoteEntry(observation)
  expect(report.status).toBe('blocked')
  expect(blockerCodes(report)).toContain('SERVICE_AUTH_OPEN')
  expect(report.checks.find((item) => item.id === 'service.auth_rejection')?.status).toBe('fail')
})

test('就绪检查未回显 traceId 或 Worker 未就绪时阻断', () => {
  const observation = readyObservation()
  observation.base.ready = {
    status: 503,
    body: { status: 'not_ready', workerReady: false, traceId: 'synthetic-trace-other' },
    error: null,
  }
  const report = evaluateRemoteEntry(observation)
  expect(blockerCodes(report)).toContain('READINESS_CHECK_FAILED')
  expect(report.checks.find((item) => item.id === 'service.ready')?.status).toBe('fail')
})

test('版本服务名不符或资源不足时阻断', () => {
  const observation = readyObservation()
  observation.base.version = {
    status: 200,
    body: { service: 'other-synthetic-service', version: '0.1.0', commit: 'synthetic1234567890' },
    error: null,
  }
  observation.ssh = { ...observation.ssh, memoryAvailableMb: 512 }
  const report = evaluateRemoteEntry(observation)
  const codes = blockerCodes(report)
  expect(codes).toContain('VERSION_CHECK_FAILED')
  expect(codes).toContain('RESOURCE_INSUFFICIENT')
  expect(report.checks.find((item) => item.id === 'host.resources')?.status).toBe('fail')
})
