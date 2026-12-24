import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { inspectBaseUrl, loadEnvObservation, parseAllowedEnv } from './env-file.mts'

test('环境文件仅解析白名单键且不保留其他秘密键', () => {
  const text = [
    '# synthetic comment',
    'TC_PLATFORM_SERVER_IP=203.0.113.10',
    'export TC_PLATFORM_BASE_URL="https://private-synthetic.example.test"',
    'UNRELATED_SECRET=synthetic-secret-value',
    'TC_PLATFORM_SERVER_IP=',
  ].join('\n')
  const parsed = parseAllowedEnv(text)
  expect(parsed).toEqual({
    TC_PLATFORM_SERVER_IP: '203.0.113.10',
    TC_PLATFORM_BASE_URL: 'https://private-synthetic.example.test',
  })
  expect(JSON.stringify(parsed)).not.toContain('synthetic-secret-value')
})

test('私网 HTTPS 基地址拒绝非 HTTPS、凭据与查询参数', () => {
  expect(inspectBaseUrl('https://platform-synthetic.example.test/')).toEqual({
    normalized: 'https://platform-synthetic.example.test',
    host: 'platform-synthetic.example.test',
    problem: null,
    port: 443,
  })
  expect(inspectBaseUrl('http://platform-synthetic.example.test').problem).toContain('https')
  expect(inspectBaseUrl('https://user:synthetic-secret@platform-synthetic.example.test').problem).toContain(
    '凭据',
  )
  expect(inspectBaseUrl('https://platform-synthetic.example.test?token=synthetic-secret').problem).toContain(
    '查询参数',
  )
  expect(inspectBaseUrl(undefined).problem).toContain('未配置')
})

test('从临时环境文件读取允许键并保留缺失阻断', () => {
  const dir = mkdtempSync(join(tmpdir(), 'remote-env-synthetic-'))
  try {
    const file = join(dir, '.env')
    writeFileSync(file, 'TC_PLATFORM_SERVER_IP=203.0.113.10\nUNRELATED=synthetic-hidden\n', 'utf8')
    const found = loadEnvObservation(dir, file, undefined)
    expect(found.envFile).toBe(file)
    expect(found.serverIp).toBe('203.0.113.10')
    expect(found.serverIpValid).toBe(true)
    expect(found.baseUrlProblem).toContain('未配置')
    const missing = loadEnvObservation(dir, join(dir, 'absent.env'), undefined)
    expect(missing.envFile).toBeNull()
    expect(missing.serverIp).toBeNull()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
