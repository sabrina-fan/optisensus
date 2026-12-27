import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { buildExportPreview, exportPreviewJson } from '../app/ic-013/hypit-lab/export-preview.ts'
import {
  selectFrameAt,
  validateCutRange,
  validateTileRequest,
} from '../app/ic-013/hypit-lab/frame-selection.ts'
import { probeMp4 } from '../app/ic-013/hypit-lab/mp4-probe.ts'
import {
  importAllowedLink,
  importOwnUpload,
  sha256Hex,
  type SourceDiagnosticCode,
  type SourcePolicy,
  type SourceResult,
} from '../app/ic-013/hypit-lab/source-policy.ts'
import { motionStateAt } from '../app/ic-013/hypit-lab/svml-motion.ts'
import { compilePreview } from '../app/ic-013/hypit-lab/svml-preview.ts'
import type { PreviewProject } from '../app/ic-013/hypit-lab/svml-types.ts'
import {
  buildPreviewCheck,
  buildPreviewPlan,
  checkBuildGate,
  compileRun,
  type RunCompileResult,
} from '../app/ic-013/hypit-lab/svrun-preview.ts'
import { upstreamTimeoutMs } from '../lib/identity-proxy.ts'

const fixtureUrl = (name: string): URL => new URL(`../public/ic-013/fixtures/${name}`, import.meta.url)
const fixtureBytes = (name: string): Promise<Buffer> => readFile(fixtureUrl(name))
const fixtureText = (name: string): Promise<string> => readFile(fixtureUrl(name), 'utf8')
const fixtureProjectText = (name: string): Promise<string> => fixtureText(`project/${name}`)

test('Hypit 分析、导入与画布写回使用对应代理超时', () => {
  const base = '/api/workbench/workspaces/ws/workbenches/ic/projects/project/hypit'
  assert.equal(upstreamTimeoutMs('workbench', `${base}/analyze`), 360_000)
  assert.equal(upstreamTimeoutMs('workbench', `${base}/import`), 120_000)
  assert.equal(upstreamTimeoutMs('workbench', `${base}/canvas`), 120_000)
  assert.equal(upstreamTimeoutMs('workbench', `${base}/unknown`), 5_000)
})

type FetchHandler = (url: string, init?: RequestInit) => Promise<Response>

function mockFetch(handler: FetchHandler): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    handler(input instanceof Request ? input.url : String(input), init)) as typeof fetch
}

function assertSourceFailure(result: SourceResult, code: SourceDiagnosticCode): void {
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.diagnostic.code, code)
}

async function verifyUploadPolicy(): Promise<void> {
  const payload = new TextEncoder().encode('synthetic-source')
  const policy: SourcePolicy = { allowedLinkOrigins: [], maxBytes: 64, timeoutMs: 50 }
  const accepted = await importOwnUpload(
    { fileName: 'my-upload.mp4', bytes: payload, mimeType: 'video/mp4' },
    policy,
  )
  assert.equal(accepted.ok, true)
  if (accepted.ok) {
    assert.equal(accepted.source.kind, 'upload')
    assert.equal(accepted.source.origin, 'upload:local')
    assert.equal(accepted.source.bytes, payload.length)
    assert.equal(accepted.source.sha256, await sha256Hex(payload))
  }
  const badPath = await importOwnUpload(
    { fileName: '../evil.mp4', bytes: payload, mimeType: 'video/mp4' },
    policy,
  )
  assertSourceFailure(badPath, 'SOURCE_PATH')
  const empty = await importOwnUpload(
    { fileName: 'empty.mp4', bytes: new Uint8Array(), mimeType: 'video/mp4' },
    policy,
  )
  assertSourceFailure(empty, 'SOURCE_TYPE')
  const tooLarge = await importOwnUpload(
    { fileName: 'big.mp4', bytes: new Uint8Array(65), mimeType: 'video/mp4' },
    policy,
  )
  assertSourceFailure(tooLarge, 'SOURCE_TOO_LARGE')
}

test('来源策略：本人上传与允许链接计算摘要，拒绝路径、未授权、凭据、重定向、超限与超时', async () => {
  const calls: string[] = []
  const body = new TextEncoder().encode('mock-video-content')
  const fetchImpl = mockFetch(async (url) => {
    calls.push(url)
    if (url.endsWith('/redirect.mp4'))
      return new Response(null, { status: 302, headers: { location: '/ok.mp4' } })
    if (url.endsWith('/notes.txt'))
      return new Response(body, { status: 200, headers: { 'content-type': 'text/plain' } })
    if (url.endsWith('/big.mp4')) {
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'video/mp4', 'content-length': '100' },
      })
    }
    if (url.endsWith('/slow.mp4')) {
      const error = new Error('timed out')
      error.name = 'AbortError'
      throw error
    }
    return new Response(body, { status: 200, headers: { 'content-type': 'video/mp4' } })
  })
  const policy: SourcePolicy = {
    allowedLinkOrigins: ['http://127.0.0.1:9'],
    maxBytes: 64,
    timeoutMs: 50,
    fetchImpl,
  }
  await verifyUploadPolicy()
  const allowed = await importAllowedLink('http://127.0.0.1:9/clip.mp4', policy)
  assert.equal(allowed.ok, true)
  if (allowed.ok) {
    assert.equal(allowed.source.kind, 'link')
    assert.equal(allowed.source.fileName, 'clip.mp4')
    assert.equal(allowed.source.origin, 'http://127.0.0.1:9')
    assert.equal(allowed.source.bytes, body.length)
    assert.equal(allowed.source.sha256, await sha256Hex(body))
  }
  assert.equal(calls.length, 1)
  assertSourceFailure(
    await importAllowedLink('https://untrusted.example/a.mp4', policy),
    'SOURCE_UNAUTHORIZED',
  )
  assertSourceFailure(
    await importAllowedLink('http://user:secret@127.0.0.1:9/clip.mp4', policy),
    'SOURCE_CREDENTIALS',
  )
  assertSourceFailure(await importAllowedLink('ftp://127.0.0.1:9/a.mp4', policy), 'SOURCE_UNAUTHORIZED')
  assert.equal(calls.length, 1)
  assertSourceFailure(await importAllowedLink('http://127.0.0.1:9/redirect.mp4', policy), 'SOURCE_REDIRECT')
  assertSourceFailure(await importAllowedLink('http://127.0.0.1:9/notes.txt', policy), 'SOURCE_TYPE')
  assertSourceFailure(await importAllowedLink('http://127.0.0.1:9/big.mp4', policy), 'SOURCE_TOO_LARGE')
  assertSourceFailure(await importAllowedLink('http://127.0.0.1:9/slow.mp4', policy), 'SOURCE_TIMEOUT')
})

test('MP4 盒子解析：合成 cuts 与 cfr25 的时长、尺寸、帧率、音轨和编码', async () => {
  const cuts = probeMp4(new Uint8Array(await fixtureBytes('cuts.mp4')))
  assert.equal(cuts.ok, true)
  if (cuts.ok) {
    assert.equal(cuts.info.durationSeconds, 3)
    assert.equal(cuts.info.width, 480)
    assert.equal(cuts.info.height, 270)
    assert.equal(cuts.info.frameRate, 30)
    assert.equal(cuts.info.hasAudio, true)
    assert.deepEqual(cuts.info.codecs, ['avc1', 'mp4a'])
    assert.equal(cuts.info.sizeBytes, 29886)
  }
  const cfr = probeMp4(new Uint8Array(await fixtureBytes('cfr25.mp4')))
  assert.equal(cfr.ok, true)
  if (cfr.ok) {
    assert.equal(cfr.info.durationSeconds, 1.2)
    assert.equal(cfr.info.width, 480)
    assert.equal(cfr.info.height, 270)
    assert.equal(cfr.info.frameRate, 25)
    assert.equal(cfr.info.hasAudio, false)
    assert.deepEqual(cfr.info.codecs, ['avc1'])
  }
  const malformed = probeMp4(new Uint8Array(24))
  assert.equal(malformed.ok, false)
  if (!malformed.ok) assert.equal(malformed.diagnostic.code, 'MEDIA_INVALID')
})

test('选帧差异与媒体边界：0.750 秒命中帧 19，画布帧 18；切段与拼图校验', () => {
  const cfr = { durationSeconds: 1.2, frameRate: 25 }
  const at75 = selectFrameAt(cfr, 0.75)
  assert.equal(at75.ok, true)
  if (at75.ok) {
    assert.deepEqual(at75.hypit, { frameIndex: 19, at: 0.76 })
    assert.deepEqual(at75.canvas, { frameIndex: 18, at: 0.72 })
  }
  const at76 = selectFrameAt(cfr, 0.76)
  assert.ok(at76.ok && at76.hypit.frameIndex === 19 && at76.canvas.frameIndex === 19)
  const at72 = selectFrameAt(cfr, 0.72)
  assert.ok(at72.ok && at72.hypit.frameIndex === 18 && at72.canvas.frameIndex === 18)
  const outOfRange = selectFrameAt(cfr, 1.5)
  assert.equal(outOfRange.ok, false)
  if (!outOfRange.ok) {
    assert.equal(outOfRange.diagnostic.code, 'MEDIA_OUT_OF_RANGE')
    assert.match(outOfRange.diagnostic.message, /1\.5/)
  }
  const cut = validateCutRange(3, 1, 2)
  assert.deepEqual(cut, { ok: true, start: 1, end: 2, seconds: 1 })
  const cutOut = validateCutRange(3, 2.5, 3.5)
  assert.equal(cutOut.ok, false)
  if (!cutOut.ok) assert.equal(cutOut.diagnostic.code, 'MEDIA_OUT_OF_RANGE')
  const tile = validateTileRequest({ durationSeconds: 3, frameRate: 30 }, [0.4, 1.4, 2.4], 3, 300)
  assert.equal(tile.ok, true)
  if (tile.ok) {
    assert.equal(tile.rows, 1)
    assert.deepEqual(
      tile.frames.map((frame) => frame.frameIndex),
      [12, 42, 72],
    )
  }
  const duplicate = validateTileRequest({ durationSeconds: 3, frameRate: 30 }, [0.401, 0.402], 2, 300)
  assert.equal(duplicate.ok, false)
  if (!duplicate.ok) assert.equal(duplicate.diagnostic.code, 'MEDIA_INVALID')
})

function requireRunOk(result: RunCompileResult): Extract<RunCompileResult, { ok: true }> {
  if (!result.ok) assert.fail(`${result.diagnostic.code}: ${result.diagnostic.message}`)
  return result
}

async function verifyControlProjects(recipes: string): Promise<void> {
  const one = requireRunOk(
    compileRun({
      runFile: 'one-clip.svrun',
      svrun: await fixtureProjectText('one-clip.svrun'),
      authorFile: 'one-clip.svml',
      svml: await fixtureProjectText('one-clip.svml'),
      recipes,
    }),
  )
  assert.deepEqual(one.project.counts, { units: 2, assets: 1, modules: 11, outputCount: 21 })
  assert.equal(checkBuildGate(one.project, one.run.targets).ok, true)
  const two = requireRunOk(
    compileRun({
      runFile: 'two-tracks.svrun',
      svrun: await fixtureProjectText('two-tracks.svrun'),
      authorFile: 'two-tracks.svml',
      svml: await fixtureProjectText('two-tracks.svml'),
      recipes,
    }),
  )
  assert.deepEqual(two.project.counts, { units: 3, assets: 2, modules: 14, outputCount: 30 })
  assert.deepEqual(two.project.film.trackIds, ['showcase-a', 'showcase-b'])
  assert.equal(checkBuildGate(two.project, two.run.targets).ok, true)
}

test('SVML / SVS / SVRun 编译：计数、计划、随包样例槽位失败与对照组通过', async () => {
  const recipes = await fixtureProjectText('recipes.svs')
  const svml = await fixtureProjectText('preview.svml')
  const svrun = await fixtureProjectText('build.svrun')
  const preview = requireRunOk(
    compileRun({ runFile: 'build.svrun', svrun, authorFile: 'preview.svml', svml, recipes }),
  )
  assert.deepEqual(preview.project.counts, { units: 2, assets: 2, modules: 13, outputCount: 28 })
  assert.equal(preview.check.frontend, '@hypit/markup/run@1')
  assert.equal(preview.check.targets.join(','), 'final.video')
  assert.equal(preview.plan.requestCount, 6)
  assert.equal(preview.plan.localRequestCount, 6)
  assert.equal(preview.plan.providerRequestCount, 0)
  assert.deepEqual(preview.plan.endpoints, [
    'media.local',
    'media.local',
    'media.local',
    'media.local',
    'media.local',
    'html.local',
  ])
  const gate = checkBuildGate(preview.project, preview.run.targets)
  assert.equal(gate.ok, false)
  if (!gate.ok) {
    assert.equal(gate.diagnostic.code, 'SVML_BUILD_FAILED')
    assert.equal(gate.diagnostic.message, 'Visual Track showcase already contains speech.')
    assert.match(gate.producerFailure, /Producer @hypit\/visual-track@1#append-visual-clip failed/)
    assert.equal(gate.outputCount, 0)
  }
  assert.deepEqual(motionStateAt(preview.project.motions['card-motion'] ?? [], 0, 150), { y: 80, opacity: 0 })
  assert.deepEqual(motionStateAt(preview.project.motions['card-motion'] ?? [], 60, 150), { y: 0, opacity: 1 })
  await verifyControlProjects(recipes)
  assert.equal(compilePreview({ svml, recipes: 'bad', sourceFile: 'preview.svml' }).ok, false)
  const badTarget = requireRunFail(
    compileRun({
      runFile: 'build.svrun',
      svrun: svrun.replace('output="final.video"', 'output="other.video"'),
      authorFile: 'preview.svml',
      svml,
      recipes,
    }),
  )
  assert.equal(badTarget.message, 'SVRun 目标不存在：other.video')
  const badAuthor = requireRunFail(
    compileRun({
      runFile: 'build.svrun',
      svrun: svrun.replace('source="./preview.svml"', 'source="../evil.svml"'),
      authorFile: 'preview.svml',
      svml,
      recipes,
    }),
  )
  assert.equal(badAuthor.code, 'SVML_INVALID')
})

function requireRunFail(result: RunCompileResult): { code: string; message: string } {
  assert.equal(result.ok, false)
  if (result.ok) assert.fail('预期编译失败')
  return result.diagnostic
}

function verifyPlanBuilders(project: PreviewProject): void {
  const run = { runFile: 'one-clip.svrun', authorSource: './one-clip.svml', targets: ['final.video'] }
  const check = buildPreviewCheck(project, run)
  const plan = buildPreviewPlan(project, run)
  assert.equal(check.sourceKind, 'run')
  assert.equal(plan.targets.join(','), 'final.video')
}

test('导出清单预览：项目源摘要、许可声明与缺失源拒绝', async () => {
  const recipes = await fixtureProjectText('recipes.svs')
  const one = requireRunOk(
    compileRun({
      runFile: 'one-clip.svrun',
      svrun: await fixtureProjectText('one-clip.svrun'),
      authorFile: 'one-clip.svml',
      svml: await fixtureProjectText('one-clip.svml'),
      recipes,
    }),
  )
  verifyPlanBuilders(one.project)
  const fetchImpl = mockFetch(async (url) => {
    const prefix = '/ic-013/fixtures/project/'
    if (!url.startsWith(prefix)) return new Response(null, { status: 404 })
    try {
      return new Response(new Uint8Array(await fixtureBytes(`project/${url.slice(prefix.length)}`)), {
        status: 200,
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  const result = await buildExportPreview({
    scenario: 'one-clip',
    project: one.project,
    targets: one.run.targets,
    fetchImpl,
  })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.manifest.format, 'hypit.export.preview@1')
  assert.equal(result.manifest.app, 'infinite-canvas')
  assert.equal(result.manifest.tool.compatibility, '@hypit/hypit 0.3.8 CLI surface')
  assert.equal(result.manifest.tool.internalUseOnly, true)
  assert.match(result.manifest.tool.licenseNotice, /Hypit\.AI/u)
  assert.equal(result.manifest.output.publishedInBrowser, false)
  const paths = result.manifest.project.map((entry) => entry.path)
  assert.deepEqual(paths, [
    'project/hypit.runtime.json',
    'project/one-clip.svml',
    'project/one-clip.svrun',
    'project/recipes.svs',
    'project/rounded.png',
  ])
  const rounded = result.manifest.project.find((entry) => entry.path === 'project/rounded.png')
  assert.ok(rounded !== undefined)
  const roundedBytes = await fixtureBytes('project/rounded.png')
  assert.equal(rounded.bytes, roundedBytes.length)
  assert.equal(rounded.sha256, await sha256Hex(new Uint8Array(roundedBytes)))
  assert.match(exportPreviewJson(result.manifest), /hypit\.export\.preview@1/u)
  await verifyMissingExport(one.project, one.run.targets, fetchImpl)
})

async function verifyMissingExport(
  project: PreviewProject,
  targets: string[],
  fetchImpl: typeof fetch,
): Promise<void> {
  const missing = await buildExportPreview({
    scenario: 'one-clip',
    project: { ...project, images: [...project.images, { id: 'missing', src: './missing.png' }] },
    targets,
    fetchImpl,
  })
  assert.equal(missing.ok, false)
  if (!missing.ok) assert.equal(missing.diagnostic.code, 'SVML_ASSET_MISSING')
}
import { creationLinks } from '../app/workbench/[workbench]/project-links.ts'
test('IC-013 正式项目入口只在无限画布出现', () => {
  const route = '/workbench/ic/projects/p/hypit?workspaceId=w'
  assert.ok(creationLinks('ic', 'w', 'p').some((link) => link.href === route))
  assert.ok(!creationLinks('cy', 'w', 'p').some((link) => link.href.includes('hypit')))
})
