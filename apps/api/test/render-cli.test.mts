import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  copyRenderInputs,
  remotionRecipe,
  renderTools,
  sha256,
  tempDir,
  transcodeRecipe,
} from './support/render-fixtures.mts'

const ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const CLI = join(ROOT, 'apps/api/dist/render/run.js')

type CliResult = {
  status: number | null
  stdout: string
  stderr: string
}

function runCli(args: readonly string[], envOverrides: Record<string, string | undefined> = {}): CliResult {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
  }
  delete env.OPTISENSUS_RENDER_APPROVALS
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete env[key]
    else env[key] = value
  }
  const result = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    timeout: 60_000,
    env,
  })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

function errorOf(stderr: string): { code: string; message: string; detail?: string } {
  const parsed = JSON.parse(stderr.trim()) as {
    ok: boolean
    error: { code: string; message: string; detail?: string }
  }
  assert.equal(parsed.ok, false)
  return parsed.error
}

test('渲染 CLI 输出固定配方成片、清单并清理临时目录', async (t) => {
  assert.ok(existsSync(CLI), '需先执行 apps/api build 生成 dist/render/run.js')
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-cli-')
  const recipePath = join(work, 'recipe.json')
  const outputPath = join(work, 'out', 'result.mp4')
  const manifestPath = join(work, 'out', 'result.json')
  const scratchRoot = join(work, 'scratch')
  const recipe = transcodeRecipe(inputs, {
    audio: { mode: 'silent' },
    output: { width: 160, height: 90, fps: 10, frames: 4 },
  })
  writeFileSync(recipePath, JSON.stringify(recipe))
  const inputBefore = sha256(readFileSync(join(inputs, 'cuts.mp4')))
  const tools = renderTools()
  const result = runCli([
    '--recipe',
    recipePath,
    '--inputs',
    inputs,
    '--output',
    outputPath,
    '--manifest',
    manifestPath,
    '--scratch',
    scratchRoot,
    '--ffmpeg',
    tools.ffmpegPath,
    '--ffprobe',
    tools.ffprobePath,
  ])
  assert.equal(result.status, 0, result.stderr)
  const stdoutManifest = JSON.parse(result.stdout.trim()) as Record<string, unknown>
  const fileManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
  assert.deepEqual(stdoutManifest, fileManifest)
  assert.equal(stdoutManifest.format, 'optisensus.render-manifest@1')
  assert.equal(stdoutManifest.ok, true)
  const output = stdoutManifest.output as { fileName: string; sha256: string; frames: number; bytes: number }
  assert.equal(output.fileName, 'result.mp4')
  assert.equal(output.frames, 4)
  assert.equal(output.sha256, sha256(readFileSync(outputPath)))
  assert.equal(output.bytes, readFileSync(outputPath).length)
  const input = stdoutManifest.input as { unchanged: boolean; sha256: string }
  assert.equal(input.unchanged, true)
  assert.equal(input.sha256, inputBefore)
  assert.equal(sha256(readFileSync(join(inputs, 'cuts.mp4'))), inputBefore)
  assert.deepEqual(readdirSync(join(work, 'out')).sort(), ['result.json', 'result.mp4'])
  assert.deepEqual(existsSync(scratchRoot) ? readdirSync(scratchRoot) : [], [])
})

test('渲染 CLI 默认阻断 Remotion，注入批准后仍报运行时不可用', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-cli-remotion-')
  const recipePath = join(work, 'remotion.json')
  writeFileSync(recipePath, JSON.stringify(remotionRecipe(inputs)))
  const outputPath = join(work, 'out', 'remotion.mp4')
  const manifestPath = join(work, 'out', 'remotion.json')
  const scratchRoot = join(work, 'scratch')
  const baseArgs = [
    '--recipe',
    recipePath,
    '--inputs',
    inputs,
    '--output',
    outputPath,
    '--manifest',
    manifestPath,
    '--scratch',
    scratchRoot,
    '--chromium',
    renderTools().chromiumPath,
  ]
  const blocked = runCli(baseArgs)
  assert.equal(blocked.status, 1)
  const error = errorOf(blocked.stderr)
  assert.equal(error.code, 'RENDER_LICENSE_BLOCKED')
  assert.match(error.detail ?? '', /^remotion:ENG-RIGHTS#04:license-blocked$/u)
  assert.equal(existsSync(outputPath), false)
  assert.equal(existsSync(manifestPath), false)
  assert.equal(existsSync(scratchRoot), false)
  const injected = runCli([
    ...baseArgs,
    '--approvals',
    JSON.stringify({
      remotion: {
        approved: true,
        basis: '测试注入批准',
        evidenceRef: 'TEST#cli',
        approvedVersion: '4.0.484',
        telemetry: 'not-required',
      },
    }),
  ])
  assert.equal(injected.status, 1)
  const unavailable = errorOf(injected.stderr)
  assert.equal(unavailable.code, 'RENDER_ENGINE_UNAVAILABLE')
  assert.equal(unavailable.detail, 'remotion:runtime-unavailable')
  assert.equal(existsSync(outputPath), false)
  assert.equal(existsSync(scratchRoot), false)
  const envInjected = runCli(baseArgs, {
    OPTISENSUS_RENDER_APPROVALS: JSON.stringify({
      remotion: { approved: true, basis: '环境注入批准', evidenceRef: 'TEST#env' },
    }),
  })
  assert.equal(envInjected.status, 1)
  assert.equal(errorOf(envInjected.stderr).code, 'RENDER_ENGINE_UNAVAILABLE')
})

test('渲染 CLI 拒绝非法参数、坏配方、坏批准与越界输出', async (t) => {
  const inputs = await copyRenderInputs(t)
  const work = await tempDir(t, 'render-cli-invalid-')
  const goodRecipe = join(work, 'recipe.json')
  writeFileSync(goodRecipe, JSON.stringify(transcodeRecipe(inputs)))
  const missing = runCli([])
  assert.equal(missing.status, 1)
  assert.equal(errorOf(missing.stderr).code, 'INVALID_INPUT')
  const unknownFlag = runCli(['--unknown', 'x'])
  assert.equal(unknownFlag.status, 1)
  assert.equal(errorOf(unknownFlag.stderr).code, 'INVALID_INPUT')
  const malformedFile = join(work, 'bad.json')
  writeFileSync(malformedFile, '{bad')
  const malformed = runCli(['--recipe', malformedFile, '--inputs', inputs, '--output', join(work, 'out.mp4')])
  assert.equal(malformed.status, 1)
  assert.equal(errorOf(malformed.stderr).code, 'INVALID_INPUT')
  const badApproval = runCli([
    '--recipe',
    goodRecipe,
    '--inputs',
    inputs,
    '--output',
    join(work, 'out.mp4'),
    '--approvals',
    '{bad',
  ])
  assert.equal(badApproval.status, 1)
  assert.equal(errorOf(badApproval.stderr).code, 'RENDER_APPROVAL_INVALID')
  const outputInInputs = runCli([
    '--recipe',
    goodRecipe,
    '--inputs',
    inputs,
    '--output',
    join(inputs, 'escaped.mp4'),
  ])
  assert.equal(outputInInputs.status, 1)
  assert.equal(errorOf(outputInInputs.stderr).code, 'RENDER_PATH_FORBIDDEN')
  assert.equal(existsSync(join(inputs, 'escaped.mp4')), false)
  const manifestInInputs = runCli([
    '--recipe',
    goodRecipe,
    '--inputs',
    inputs,
    '--output',
    join(work, 'ok.mp4'),
    '--manifest',
    join(inputs, 'manifest.json'),
  ])
  assert.equal(manifestInInputs.status, 1)
  assert.equal(errorOf(manifestInInputs.stderr).code, 'RENDER_PATH_FORBIDDEN')
  assert.equal(existsSync(join(inputs, 'manifest.json')), false)
  assert.equal(existsSync(join(work, 'ok.mp4')), false)
})
