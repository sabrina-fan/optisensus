import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient, type ApiResponse } from './support/identity-http-client.mts'
import { startTaskHarness, type TaskHarness, type TaskScenario } from './support/tasks-http-harness.mts'
import {
  cardRecipe,
  fixturesDir,
  remotionRecipe,
  transcodeRecipe,
  VALID_FRAGMENT,
} from './support/render-fixtures.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness({
    extraEnv: { OPTISENSUS_RENDER_INPUT_ROOT: fixturesDir },
  })
})

after(async () => {
  await h?.close()
})

type RenderClient = {
  engines(): Promise<ApiResponse>
  astCheck(body: unknown): Promise<ApiResponse>
  preflight(body: unknown): Promise<ApiResponse>
}

function clientFor(sc: TaskScenario): RenderClient {
  const prefix =
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}` +
    `/projects/${sc.project.id}/render-sandbox`
  const request = (method: string, path: string, body?: unknown): Promise<ApiResponse> =>
    createApiClient(h.base).request(`${prefix}${path}`, {
      method,
      cookie: sc.group.account.cookie,
      ...(body === undefined ? {} : { body }),
    })
  return {
    engines: () => request('GET', '/engines'),
    astCheck: (body) => request('POST', '/ast-check', body),
    preflight: (body) => request('POST', '/preflight', body),
  }
}

type EngineAccessView = {
  engine: string
  license: {
    approved: boolean
    state: string
    basis: string
    evidenceRef: string
    telemetry?: string
    approvedVersion?: string
  }
  runtime: { implemented: boolean; available: boolean; executable: boolean; executed: boolean }
  blockedCode?: string
  blockedReason?: string
}

type EnginesBody = {
  status: string
  approvalsSource: string
  engines: EngineAccessView[]
  templates: { id: string; version: number; engine: string }[]
  fonts: { family: string; license: string; approved: boolean }[]
  sandbox: {
    profile: string
    network: { mode: string; allowlist: string[]; blockAllExternal: boolean; cdpRequestGuard: boolean }
    filesystem: { rootfs: string; mounts: { target: string; mode: string }[] }
    limits: { timeoutMs: number }
  }
  recipeFormat: string
}

function codeOf(response: ApiResponse): string {
  return (response.body as { code?: string }).code ?? ''
}

test('渲染沙箱接口复用平台项目授权', async () => {
  const ic = await h.scenario('ic')
  const cy = await h.scenario('cy')
  const prefix = `/v1/workbench/workspaces/${ic.group.workspaceId}/workbenches/${ic.group.workbench}/projects/${ic.project.id}/render-sandbox`
  const anonymous = await createApiClient(h.base).request(`${prefix}/engines`, { method: 'GET' })
  assert.equal(anonymous.status, 401, anonymous.text)
  const crossWorkspace = await createApiClient(h.base).request(`${prefix}/engines`, {
    method: 'GET',
    cookie: cy.group.account.cookie,
  })
  assert.ok(
    crossWorkspace.status >= 400 && crossWorkspace.status < 500,
    `跨工作区应被拒绝：${crossWorkspace.status} ${crossWorkspace.text}`,
  )
  const badProject = await createApiClient(h.base).request(
    `/v1/workbench/workspaces/${ic.group.workspaceId}/workbenches/${ic.group.workbench}/projects/not-a-project/render-sandbox/engines`,
    { method: 'GET', cookie: ic.group.account.cookie },
  )
  assert.ok(badProject.status >= 400 && badProject.status < 500)
})

test('引擎清单默认标记 Remotion 许可阻断且从不执行', async () => {
  const sc = await h.scenario('ic')
  const response = await clientFor(sc).engines()
  assert.equal(response.status, 200, response.text)
  const body = response.body as EnginesBody
  assert.equal(body.status, 'ok')
  assert.equal(body.approvalsSource, 'default')
  assert.equal(body.recipeFormat, 'optisensus.render-recipe@1')
  assert.deepEqual(
    body.engines.map((item) => item.engine),
    ['ffmpeg', 'chromium-static', 'remotion'],
  )
  for (const engine of ['ffmpeg', 'chromium-static']) {
    const item = body.engines.find((entry) => entry.engine === engine)
    assert.ok(item !== undefined)
    assert.equal(item.license.approved, true)
    assert.equal(item.license.state, 'approved')
    assert.equal(item.runtime.implemented, true)
    assert.equal(item.runtime.available, true)
    assert.equal(item.runtime.executable, true)
    assert.equal(item.runtime.executed, false)
    assert.equal(item.blockedCode, undefined)
  }
  const remotion = body.engines.find((entry) => entry.engine === 'remotion')
  assert.ok(remotion !== undefined)
  assert.equal(remotion.license.approved, false)
  assert.equal(remotion.license.state, 'blocked')
  assert.equal(remotion.license.evidenceRef, 'ENG-RIGHTS#04')
  assert.equal(remotion.license.telemetry, 'unresolved')
  assert.match(remotion.license.basis, /4\.0\.484/u)
  assert.match(remotion.license.basis, /Company License/u)
  assert.equal(remotion.runtime.implemented, false)
  assert.equal(remotion.runtime.available, false)
  assert.equal(remotion.runtime.executable, false)
  assert.equal(remotion.runtime.executed, false)
  assert.equal(remotion.blockedCode, 'RENDER_LICENSE_BLOCKED')
  assert.deepEqual(
    body.templates.map((template) => template.id),
    ['card', 'transcode', 'remotion-card'],
  )
  assert.deepEqual(body.fonts, [
    {
      family: 'Noto Sans CJK SC',
      license: 'OFL-1.1',
      source: 'Linux 渲染镜像 fonts-noto-cjk（macOS 本机验收回退系统 CJK 字体）',
      approved: true,
    },
  ])
  assert.equal(body.sandbox.profile, 'optisensus-render-sandbox@1')
  assert.equal(body.sandbox.network.mode, 'none')
  assert.equal(body.sandbox.network.blockAllExternal, true)
  assert.equal(body.sandbox.network.cdpRequestGuard, true)
  assert.deepEqual(body.sandbox.network.allowlist, ['data:', 'about:'])
  assert.equal(body.sandbox.filesystem.rootfs, 'read-only')
  assert.deepEqual(body.sandbox.filesystem.mounts, [
    { source: 'job-input', target: '/work/input', mode: 'ro' },
    { source: 'job-output', target: '/work/output', mode: 'rw' },
  ])
  assert.equal(body.sandbox.limits.timeoutMs, 30_000)
})

test('AST 检查接口返回指纹并拒绝非白名单片段', async () => {
  const sc = await h.scenario('ic')
  const client = clientFor(sc)
  const safe = await client.astCheck({ source: VALID_FRAGMENT })
  assert.equal(safe.status, 200, safe.text)
  const safeBody = safe.body as {
    status: string
    check: {
      fingerprint: string
      digest: string
      bytes: number
      nodes: number
      exports: string[]
      requiredExports: string[]
      requiredPrefix: string
      allowedTags: string[]
      limits: { maxNodes: number }
    }
  }
  assert.equal(safeBody.status, 'ok')
  assert.match(safeBody.check.fingerprint, /^[0-9a-f]{64}$/u)
  assert.match(safeBody.check.digest, /^[0-9a-f]{64}$/u)
  assert.equal(safeBody.check.bytes, Buffer.byteLength(VALID_FRAGMENT))
  assert.ok(safeBody.check.nodes > 0)
  assert.deepEqual(safeBody.check.exports, ['Creative', 'CaptionArt'])
  assert.deepEqual(safeBody.check.requiredExports, ['Creative', 'CaptionArt'])
  assert.match(safeBody.check.requiredPrefix, /^import React from 'react';/u)
  assert.ok(safeBody.check.allowedTags.includes('div'))
  assert.ok(safeBody.check.allowedTags.includes('svg'))
  assert.ok(!safeBody.check.allowedTags.includes('iframe'))
  assert.equal(safeBody.check.limits.maxNodes, 40_000)
  const malicious = await client.astCheck({
    source: VALID_FRAGMENT.replace('String(f)', 'String(fetch("https://evil.test"))'),
  })
  assert.equal(malicious.status, 403, malicious.text)
  assert.equal(codeOf(malicious), 'RENDER_AST_REJECTED')
  const maliciousBody = malicious.body as { message: string; detail: string }
  assert.ok(maliciousBody.message.length > 0)
  assert.match(maliciousBody.detail, /^BLOCKED_IDENTIFIER:fetch$/u)
  const tag = await client.astCheck({
    source: VALID_FRAGMENT.replace('<div>{String(f)}</div>', '<iframe>{String(f)}</iframe>'),
  })
  assert.equal(tag.status, 403)
  assert.equal((tag.body as { detail: string }).detail, 'JSX_TAG:iframe')
  const badBody = await client.astCheck({ source: VALID_FRAGMENT, extra: 1 })
  assert.equal(badBody.status, 400)
  assert.equal(codeOf(badBody), 'INVALID_INPUT')
})

test('预检接口允许固定卡片与转码配方并返回完整计划', async () => {
  const sc = await h.scenario('ic')
  const client = clientFor(sc)
  const cardResponse = await client.preflight({ recipe: cardRecipe(fixturesDir) })
  assert.equal(cardResponse.status, 200, cardResponse.text)
  const card = (cardResponse.body as { status: string; preflight: Record<string, unknown> }).preflight
  assert.equal((cardResponse.body as { status: string }).status, 'ok')
  assert.equal(card.status, 'allowed')
  assert.equal(card.engine, 'chromium-static')
  assert.match(String(card.recipeDigest), /^[0-9a-f]{64}$/u)
  const license = card.license as EngineAccessView
  assert.equal(license.license.approved, true)
  assert.equal(license.runtime.executable, true)
  assert.equal(license.runtime.executed, false)
  assert.equal((card.template as { label: string }).label, 'card@1')
  assert.deepEqual(card.output, {
    width: 320,
    height: 180,
    fps: 10,
    frames: 3,
    durationSeconds: 0.3,
    video: { codec: 'h264', pixelFormat: 'yuv420p' },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, mode: 'silent' },
  })
  assert.deepEqual(card.font, { family: 'Noto Sans CJK SC', license: 'OFL-1.1', approved: true })
  assert.equal((card.fragment as { validated: boolean }).validated, true)
  assert.equal((card.fragment as { executed: boolean }).executed, false)
  const sandbox = card.sandbox as { network: { mode: string }; filesystem: { rootfs: string } }
  assert.equal(sandbox.network.mode, 'none')
  assert.equal(sandbox.filesystem.rootfs, 'read-only')
  const checks = card.checks as Record<string, boolean>
  assert.ok(Object.values(checks).every((value) => value === true))
  const transcodeResponse = await client.preflight({ recipe: transcodeRecipe(fixturesDir) })
  assert.equal(transcodeResponse.status, 200, transcodeResponse.text)
  const transcode = (transcodeResponse.body as { preflight: Record<string, unknown> }).preflight
  assert.equal(transcode.engine, 'ffmpeg')
  const inputMedia = transcode.inputMedia as {
    durationSeconds: number
    video: { codec: string; width: number; height: number; frameRate: number }
    audio: { codec: string; sampleRate: number; channels: number }
  }
  assert.equal(inputMedia.durationSeconds, 3)
  assert.deepEqual(inputMedia.video, { codec: 'h264', width: 480, height: 270, frameRate: 30 })
  assert.deepEqual(inputMedia.audio, { codec: 'aac', sampleRate: 16000, channels: 1 })
  assert.equal(transcode.font as unknown, undefined)
  assert.equal(transcode.fragment as unknown, undefined)
})

test('预检接口阻断 Remotion、非法 AST、越界路径、禁用字体与错误规格', async () => {
  const sc = await h.scenario('ic')
  const client = clientFor(sc)
  const remotion = await client.preflight({ recipe: remotionRecipe(fixturesDir) })
  assert.equal(remotion.status, 403, remotion.text)
  assert.equal(codeOf(remotion), 'RENDER_LICENSE_BLOCKED')
  const remotionBody = remotion.body as { message: string; detail: string }
  assert.match(remotionBody.message, /未获许可|许可未放行/u)
  assert.equal(remotionBody.detail, 'remotion:ENG-RIGHTS#04:license-blocked')
  assert.equal(JSON.stringify(remotion.body).includes('"executed":true'), false)
  const ast = await client.preflight({
    recipe: cardRecipe(fixturesDir, {
      fragment: VALID_FRAGMENT.replace('String(f)', 'String(window.name)'),
    }),
  })
  assert.equal(ast.status, 403)
  assert.equal(codeOf(ast), 'RENDER_AST_REJECTED')
  assert.equal((ast.body as { detail: string }).detail, 'BLOCKED_IDENTIFIER:window')
  const font = await client.preflight({
    recipe: cardRecipe(fixturesDir, { font: { family: 'Microsoft YaHei' } }),
  })
  assert.equal(font.status, 403)
  assert.equal(codeOf(font), 'RENDER_FONT_FORBIDDEN')
  assert.equal((font.body as { detail: string }).detail, 'FONT:Microsoft YaHei')
  const path = await client.preflight({
    recipe: transcodeRecipe(fixturesDir, {
      input: { ...(transcodeRecipe(fixturesDir).input as object), path: '../cuts.mp4' },
    }),
  })
  assert.equal(path.status, 403)
  assert.equal(codeOf(path), 'RENDER_PATH_FORBIDDEN')
  assert.equal((path.body as { detail: string }).detail, 'PATH:input.path')
  const sha = await client.preflight({
    recipe: transcodeRecipe(fixturesDir, {
      input: { ...(transcodeRecipe(fixturesDir).input as object), sha256: '0'.repeat(64) },
    }),
  })
  assert.equal(sha.status, 422)
  assert.equal(codeOf(sha), 'RENDER_INPUT_MISMATCH')
  assert.equal((sha.body as { detail: string }).detail, 'INPUT:sha256')
  const version = await client.preflight({
    recipe: { ...cardRecipe(fixturesDir), version: 2 },
  })
  assert.equal(version.status, 400)
  assert.equal(codeOf(version), 'RENDER_VERSION_MISMATCH')
  const template = await client.preflight({
    recipe: { ...cardRecipe(fixturesDir), template: { id: 'unknown', version: 1 } },
  })
  assert.equal(template.status, 400)
  assert.equal(codeOf(template), 'RENDER_TEMPLATE_INVALID')
  const extra = await client.preflight({
    recipe: cardRecipe(fixturesDir),
    outputPath: '/tmp/should-not-exist.mp4',
  })
  assert.equal(extra.status, 400)
  assert.equal(codeOf(extra), 'INVALID_INPUT')
  const malformed = await client.preflight({ recipe: { ...cardRecipe(fixturesDir), output: { width: 320 } } })
  assert.equal(malformed.status, 400)
  assert.equal(codeOf(malformed), 'RENDER_RECIPE_INVALID')
})
