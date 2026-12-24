import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AST_PREVIEW_SAMPLES, SAFE_FRAGMENT, checkAstPreview } from '../app/mp-007/render-lab/ast-preview.ts'
import { RECIPE_SCENARIOS } from '../app/mp-007/render-lab/recipe-scenarios.ts'
import {
  LAB_SANDBOX_POLICY,
  defaultLabApprovals,
  evaluateRecipeScenario,
  injectedRemotionApprovals,
  listLabEngineAccess,
  resolveLabEngineAccess,
} from '../app/mp-007/render-lab/render-lab-model.ts'

test('默认许可门禁阻断 Remotion，注入批准仍不可执行且从不执行', () => {
  const defaults = defaultLabApprovals()
  const remotion = resolveLabEngineAccess('remotion', defaults)
  assert.equal(remotion.license.approved, false)
  assert.equal(remotion.license.state, 'blocked')
  assert.equal(remotion.license.evidenceRef, 'ENG-RIGHTS#04')
  assert.equal(remotion.license.telemetry, 'unresolved')
  assert.match(remotion.license.basis, /书面放行/u)
  assert.deepEqual(remotion.runtime, {
    implemented: false,
    available: false,
    executable: false,
    executed: false,
  })
  assert.equal(remotion.blockedCode, 'RENDER_LICENSE_BLOCKED')

  const injected = injectedRemotionApprovals()
  const approved = resolveLabEngineAccess('remotion', injected)
  assert.equal(approved.license.approved, true)
  assert.equal(approved.license.state, 'approved')
  assert.equal(approved.license.approvedVersion, '4.0.484')
  assert.equal(approved.runtime.executable, false)
  assert.equal(approved.runtime.executed, false)
  assert.equal(approved.blockedCode, 'RENDER_ENGINE_UNAVAILABLE')
  assert.equal(resolveLabEngineAccess('remotion', defaults).blockedCode, 'RENDER_LICENSE_BLOCKED')

  const engines = listLabEngineAccess(defaults)
  assert.deepEqual(
    engines.map((entry) => entry.engine),
    ['ffmpeg', 'chromium-static', 'remotion'],
  )
  assert.equal(engines[0]?.runtime.executable, true)
  assert.equal(engines[1]?.runtime.executable, true)
  assert.ok(engines.every((entry) => entry.runtime.executed === false))
})

test('固定配方允许场景通过预检，输出规格与检查均显式且 executed 恒为 false', () => {
  const approvals = defaultLabApprovals()
  const card = evaluateRecipeScenario('card-allowed', approvals)
  assert.equal(card.state, 'allowed')
  assert.equal(card.code, null)
  assert.equal(card.executed, false)
  assert.equal(card.engine, 'chromium-static')
  assert.equal(card.templateLabel, 'card@1')
  assert.equal(card.detail, undefined)
  assert.deepEqual(card.output, {
    width: 320,
    height: 180,
    fps: 10,
    frames: 3,
    durationSeconds: 0.3,
    video: { codec: 'h264', pixelFormat: 'yuv420p' },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, mode: 'silent' },
  })
  assert.ok(Object.values(card.checks ?? {}).length >= 10)
  assert.ok(Object.values(card.checks ?? {}).every(Boolean))
  assert.equal(card.license?.runtime.executed, false)

  const transcode = evaluateRecipeScenario('transcode-allowed', approvals)
  assert.equal(transcode.state, 'allowed')
  assert.equal(transcode.engine, 'ffmpeg')
  assert.equal(transcode.output?.audio.mode, 'source')
  assert.equal(transcode.output?.frames, 8)
  assert.equal(transcode.output?.fps, 15)
})

test('拒绝场景返回固定代码与诊断，且 AST 预检覆盖所有样例', () => {
  const approvals = defaultLabApprovals()
  const cases: [string, string, string][] = [
    ['version-mismatch', 'RENDER_VERSION_MISMATCH', 'VERSION:2'],
    ['template-invalid', 'RENDER_TEMPLATE_INVALID', 'TEMPLATE:unknown'],
    ['font-forbidden', 'RENDER_FONT_FORBIDDEN', 'FONT:Microsoft YaHei'],
    ['path-forbidden', 'RENDER_PATH_FORBIDDEN', 'PATH:input.path'],
    ['audio-invalid', 'RENDER_RECIPE_INVALID', 'AUDIO_MODE:card'],
    ['frame-invalid', 'RENDER_RECIPE_INVALID', 'RANGE:output.frames'],
    ['ast-rejected', 'RENDER_AST_REJECTED', 'BLOCKED_IDENTIFIER:fetch'],
  ]
  for (const [id, code, detail] of cases) {
    const result = evaluateRecipeScenario(id, approvals)
    assert.equal(result.state, 'blocked', id)
    assert.equal(result.code, code, id)
    assert.equal(result.detail, detail, id)
    assert.equal(result.executed, false, id)
    assert.equal(result.output, undefined, id)
  }
  const blockedRemotion = evaluateRecipeScenario('remotion-blocked', approvals)
  assert.equal(blockedRemotion.code, 'RENDER_LICENSE_BLOCKED')
  const approvedRemotion = evaluateRecipeScenario('remotion-blocked', injectedRemotionApprovals())
  assert.equal(approvedRemotion.code, 'RENDER_ENGINE_UNAVAILABLE')
  assert.equal(approvedRemotion.executed, false)
  assert.equal(approvedRemotion.output, undefined)

  assert.equal(evaluateRecipeScenario('card-allowed', injectedRemotionApprovals()).state, 'allowed')
  assert.equal(evaluateRecipeScenario('unknown-scenario', approvals).code, 'RENDER_TEMPLATE_INVALID')
  assert.equal(new Set(RECIPE_SCENARIOS.map((item) => item.id)).size, RECIPE_SCENARIOS.length)
})

test('浏览器 AST 示意校验允许安全片段并拒绝全部攻击样例', () => {
  const safe = checkAstPreview(SAFE_FRAGMENT)
  assert.equal(safe.ok, true)
  assert.equal(safe.code, 'OK')
  assert.equal(safe.status, 'allowed')
  assert.ok(Object.values(safe.checks).every(Boolean))
  for (const sample of AST_PREVIEW_SAMPLES) {
    const result = checkAstPreview(sample.source)
    assert.equal(result.ok, sample.id === 'safe', sample.id)
    assert.equal(result.code, sample.id === 'safe' ? 'OK' : 'RENDER_AST_REJECTED', sample.id)
    assert.equal(result.status, sample.id === 'safe' ? 'allowed' : 'rejected', sample.id)
  }
  assert.equal(checkAstPreview('').detail, 'SOURCE_EMPTY')
  assert.equal(checkAstPreview('export const Creative = 1').detail, 'IMPORT_PREFIX')
  assert.equal(checkAstPreview(SAFE_FRAGMENT.repeat(1000)).detail, 'SOURCE_TOO_LARGE')
})

test('沙箱策略声明无网无凭据、只读根、原子发布与全路径清理', () => {
  assert.equal(LAB_SANDBOX_POLICY.profile, 'optisensus-render-sandbox@1')
  assert.equal(LAB_SANDBOX_POLICY.network.mode, 'none')
  assert.deepEqual([...LAB_SANDBOX_POLICY.network.allowlist], ['data:', 'about:'])
  assert.equal(LAB_SANDBOX_POLICY.network.cdpRequestGuard, true)
  assert.equal(LAB_SANDBOX_POLICY.env.inheritHost, false)
  assert.equal(LAB_SANDBOX_POLICY.env.platformCredentials, 'cleared')
  assert.deepEqual(
    [...LAB_SANDBOX_POLICY.env.allowlist],
    ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'NODE_ENV'],
  )
  assert.equal(LAB_SANDBOX_POLICY.filesystem.rootfs, 'read-only')
  assert.equal(LAB_SANDBOX_POLICY.filesystem.scratchCleanup, 'always')
  assert.equal(LAB_SANDBOX_POLICY.tempFiles.publish, 'atomic-rename')
  assert.equal(LAB_SANDBOX_POLICY.tempFiles.cleanupOnSuccess, true)
  assert.equal(LAB_SANDBOX_POLICY.tempFiles.cleanupOnFailure, true)
  assert.equal(LAB_SANDBOX_POLICY.tempFiles.cleanupOnTimeout, true)
})
