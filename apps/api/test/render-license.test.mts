import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderApprovalsFromEnv, renderInputRootFromEnv } from '../src/render/config.ts'
import {
  defaultRenderApprovals,
  listEngineAccess,
  parseRenderApprovals,
  requireEngineExecutable,
  resolveEngineAccess,
} from '../src/render/license.ts'
import { expectRenderError } from './support/render-fixtures.mts'

test('默认许可门禁允许 FFmpeg 与受控 Chromium，阻断 Remotion', () => {
  const approvals = defaultRenderApprovals()
  const access = listEngineAccess(approvals)
  assert.deepEqual(
    access.map((item) => item.engine),
    ['ffmpeg', 'chromium-static', 'remotion'],
  )
  for (const engine of ['ffmpeg', 'chromium-static'] as const) {
    const item = resolveEngineAccess(engine, approvals)
    assert.equal(item.license.approved, true)
    assert.equal(item.license.state, 'approved')
    assert.equal(item.runtime.implemented, true)
    assert.equal(item.runtime.available, true)
    assert.equal(item.runtime.executable, true)
    assert.equal(item.runtime.executed, false)
    assert.equal(item.blockedCode, undefined)
    assert.equal(requireEngineExecutable(engine, approvals).runtime.executable, true)
  }
  const remotion = resolveEngineAccess('remotion', approvals)
  assert.equal(remotion.license.approved, false)
  assert.equal(remotion.license.state, 'blocked')
  assert.equal(remotion.license.evidenceRef, 'ENG-RIGHTS#04')
  assert.equal(remotion.license.telemetry, 'unresolved')
  assert.match(remotion.license.basis, /4\.0\.484/u)
  assert.match(remotion.license.basis, /书面放行/u)
  assert.match(remotion.license.basis, /Company License/u)
  assert.match(remotion.license.basis, /遥测/u)
  assert.equal(remotion.runtime.implemented, false)
  assert.equal(remotion.runtime.available, false)
  assert.equal(remotion.runtime.executable, false)
  assert.equal(remotion.runtime.executed, false)
  assert.equal(remotion.blockedCode, 'RENDER_LICENSE_BLOCKED')
  const error = expectRenderError(
    () => requireEngineExecutable('remotion', approvals),
    'RENDER_LICENSE_BLOCKED',
    /remotion:ENG-RIGHTS#04:license-blocked/u,
  )
  assert.equal(error.status, 403)
  assert.match(error.message, /ENG-RIGHTS/u)
})

test('可注入批准配置仍禁止运行 Remotion，且拒绝非法配置', () => {
  const injected = parseRenderApprovals(
    JSON.stringify({
      remotion: {
        approved: true,
        basis: '测试注入：已获书面放行假设（仅验证门禁）',
        evidenceRef: 'TEST#remotion',
        approvedVersion: '4.0.484',
        telemetry: 'not-required',
      },
    }),
  )
  assert.equal(injected.ffmpeg.approved, true)
  assert.equal(injected['chromium-static'].approved, true)
  const remotion = resolveEngineAccess('remotion', injected)
  assert.equal(remotion.license.approved, true)
  assert.equal(remotion.license.state, 'approved')
  assert.equal(remotion.license.approvedVersion, '4.0.484')
  assert.equal(remotion.license.telemetry, 'not-required')
  assert.equal(remotion.runtime.implemented, false)
  assert.equal(remotion.runtime.available, false)
  assert.equal(remotion.runtime.executable, false)
  assert.equal(remotion.runtime.executed, false)
  assert.equal(remotion.blockedCode, 'RENDER_ENGINE_UNAVAILABLE')
  const unavailable = expectRenderError(
    () => requireEngineExecutable('remotion', injected),
    'RENDER_ENGINE_UNAVAILABLE',
    'remotion:runtime-unavailable',
  )
  assert.equal(unavailable.status, 422)
  const deniedFfmpeg = parseRenderApprovals(
    JSON.stringify({ ffmpeg: { approved: false, basis: '测试停用', evidenceRef: 'TEST#ffmpeg' } }),
  )
  expectRenderError(
    () => requireEngineExecutable('ffmpeg', deniedFfmpeg),
    'RENDER_LICENSE_BLOCKED',
    /ffmpeg:TEST#ffmpeg:license-blocked/u,
  )
  assert.deepEqual(parseRenderApprovals(undefined), defaultRenderApprovals())
  assert.deepEqual(parseRenderApprovals('   '), defaultRenderApprovals())
  const invalid = [
    '{bad',
    '[]',
    '{"unknown":{"approved":true}}',
    '{"ffmpeg":{"approved":"yes"}}',
    '{"ffmpeg":{"approved":true,"basis":""}}',
    '{"ffmpeg":{"approved":true,"evidenceRef":""}}',
    '{"ffmpeg":{"approved":true,"extra":1}}',
    '{"ffmpeg":{"approved":true,"telemetry":"maybe"}}',
    '{"ffmpeg":{"approved":true,"approvedVersion":1}}',
  ]
  for (const raw of invalid) {
    expectRenderError(() => parseRenderApprovals(raw), 'RENDER_APPROVAL_INVALID')
  }
})

test('环境配置读取批准覆盖与渲染输入目录', () => {
  assert.deepEqual(renderApprovalsFromEnv({}), defaultRenderApprovals())
  const injected = renderApprovalsFromEnv({
    OPTISENSUS_RENDER_APPROVALS: JSON.stringify({
      remotion: { approved: true, basis: '环境注入批准', evidenceRef: 'ENV#test' },
    }),
  })
  assert.equal(injected.remotion.approved, true)
  assert.equal(injected.ffmpeg.approved, true)
  expectRenderError(
    () => renderApprovalsFromEnv({ OPTISENSUS_RENDER_APPROVALS: '{bad' }),
    'RENDER_APPROVAL_INVALID',
  )
  expectRenderError(
    () => renderInputRootFromEnv({}),
    'RENDER_SANDBOX_UNAVAILABLE',
    'CONFIG:OPTISENSUS_RENDER_INPUT_ROOT',
  )
  expectRenderError(
    () => renderInputRootFromEnv({ OPTISENSUS_RENDER_INPUT_ROOT: '   ' }),
    'RENDER_SANDBOX_UNAVAILABLE',
    'CONFIG:OPTISENSUS_RENDER_INPUT_ROOT',
  )
  assert.equal(renderInputRootFromEnv({ OPTISENSUS_RENDER_INPUT_ROOT: '/data/inputs' }), '/data/inputs')
})
