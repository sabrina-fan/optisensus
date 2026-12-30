import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { checkRenderFragment } from './ast.ts'
import type {
  EngineResult,
  PreflightResult,
  PreparedRecipe,
  RenderToolPaths,
  ResolvedTools,
} from './engine-types.ts'
import { renderFail } from './errors.ts'
import { materializeInput, type VerifiedInput } from './input.ts'
import { requireEngineExecutable, type RenderApprovals } from './license.ts'
import {
  assertVideoInputUsable,
  probeMediaFile,
  verifyOutputProbe,
  type MediaToolDeps,
  type OutputSummary,
  type ProbedMedia,
} from './media.ts'
import { parseRecipe, recipeDigest, type RenderRecipe } from './recipe.ts'
import { renderCard } from './render-card.ts'
import { renderFfmpeg } from './render-ffmpeg.ts'
import { buildSandboxEnv } from './sandbox-policy.ts'
import { createSandboxJob } from './sandbox-runtime.ts'
import type { SandboxJob } from './sandbox-types.ts'
import {
  cleanupSandboxScratch,
  createSandboxScratch,
  type SandboxScratch,
  type StageTarget,
} from './scratch.ts'
import { findRenderTemplate, fontManifestEntry } from './templates.ts'

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function remainingMs(deadline: number, label = '渲染'): number {
  const remaining = deadline - Date.now()
  if (remaining <= 0) renderFail('RENDER_TIMEOUT', `${label}超过时限`)
  return remaining
}

function resolveExecutablePath(raw: string): string {
  if (raw.includes('/')) return raw
  const pathEnv = process.env.PATH ?? ''
  for (const dir of pathEnv.split(':')) {
    if (dir.length === 0) continue
    const candidate = resolve(dir, raw)
    try {
      accessSync(candidate, constants.X_OK)
      if (statSync(candidate).isFile()) return candidate
    } catch {
      /* 继续搜索 PATH */
    }
  }
  return raw
}

export function resolveTools(tools: RenderToolPaths | undefined): ResolvedTools {
  const chromium = tools?.chromiumPath ?? process.env.HYPIT_CHROMIUM_PATH ?? 'chromium'
  return {
    ffmpegPath: resolveExecutablePath(tools?.ffmpegPath ?? process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg'),
    ffprobePath: resolveExecutablePath(
      tools?.ffprobePath ?? process.env.OPTISENSUS_RENDER_FFPROBE ?? 'ffprobe',
    ),
    chromiumPath: resolveExecutablePath(chromium),
  }
}

export function prepareRecipe(input: unknown, approvals: RenderApprovals): PreparedRecipe {
  const recipe = parseRecipe(input)
  const template = findRenderTemplate(recipe.template.id, recipe.template.version)
  if (template === undefined) {
    return renderFail(
      'RENDER_TEMPLATE_INVALID',
      '模板不存在',
      `${recipe.template.id}@${recipe.template.version}`,
    )
  }
  const fragment =
    recipe.fragment === undefined
      ? undefined
      : { ...checkRenderFragment(recipe.fragment), source: recipe.fragment }
  const license = requireEngineExecutable(recipe.engine, approvals)
  return {
    recipe,
    template,
    digest: recipeDigest(recipe),
    license,
    ...(fragment === undefined ? {} : { fragment }),
  }
}

export function expectedOutput(recipe: RenderRecipe): PreflightResult['output'] {
  return {
    width: recipe.output.width,
    height: recipe.output.height,
    fps: recipe.output.fps,
    frames: recipe.output.frames,
    durationSeconds: round3(recipe.output.frames / recipe.output.fps),
    video: { codec: 'h264', pixelFormat: 'yuv420p' },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, mode: recipe.audio.mode },
  }
}

export function inputMediaView(probe: ProbedMedia): NonNullable<PreflightResult['inputMedia']> {
  const video = probe.video
  if (video === null) return renderFail('RENDER_INPUT_MISMATCH', '输入视频不含视频流', 'INPUT:video')
  return {
    durationSeconds: probe.durationSeconds,
    video: {
      codec: video.codec,
      width: video.width,
      height: video.height,
      frameRate: round3(video.frameRate),
    },
    audio:
      probe.audio === null
        ? null
        : {
            codec: probe.audio.codec,
            sampleRate: probe.audio.sampleRate,
            channels: probe.audio.channels,
          },
  }
}

export function fragmentView(
  prepared: PreparedRecipe,
): { sha256: string; fingerprint: string; validated: true; executed: false } | undefined {
  if (prepared.fragment === undefined) return undefined
  return {
    sha256: prepared.fragment.digest,
    fingerprint: prepared.fragment.fingerprint,
    validated: true,
    executed: false,
  }
}

export function fontView(prepared: PreparedRecipe): PreflightResult['font'] {
  if (prepared.recipe.font === undefined) return undefined
  const entry = fontManifestEntry(prepared.recipe.font.family)
  if (entry === undefined) return undefined
  return { family: entry.family, license: entry.license, approved: true }
}

export async function probeTranscodeInput(
  recipe: RenderRecipe,
  verified: VerifiedInput,
  tools: ResolvedTools,
): Promise<ProbedMedia> {
  const scratch = await createSandboxScratch()
  try {
    const job = createSandboxJob(scratch)
    const materialized = await materializeInput(verified, scratch.inputDir)
    const env = buildSandboxEnv({
      tmpDir: scratch.tmpDir,
      homeDir: scratch.homeDir,
      configDir: scratch.configDir,
      cacheDir: scratch.cacheDir,
    })
    const probe = await probeMediaFile({
      path: materialized.path,
      job,
      deps: { ffmpegPath: tools.ffmpegPath, ffprobePath: tools.ffprobePath },
      env,
      timeoutMs: Math.min(15_000, Math.max(1_000, recipe.timeoutMs)),
      countFrames: false,
      invalidCode: 'RENDER_INPUT_MISMATCH',
    })
    assertVideoInputUsable(probe, recipe)
    return probe
  } finally {
    await cleanupSandboxScratch(scratch).catch(() => undefined)
  }
}

export async function executeEngine(input: {
  lookMedia?: ReadonlyMap<string, Buffer> | undefined
  prepared: PreparedRecipe
  verified: VerifiedInput
  scratch: SandboxScratch
  job: SandboxJob
  stagePath: string
  env: NodeJS.ProcessEnv
  tools: ResolvedTools
  deadline: number
}): Promise<EngineResult> {
  const { prepared, scratch, job, env, tools, deadline, stagePath } = input
  const recipe = prepared.recipe
  if (recipe.engine === 'chromium-static') {
    const title = recipe.title ?? renderFail('RENDER_RECIPE_INVALID', '模板要求标题')
    const family = recipe.font?.family ?? renderFail('RENDER_RECIPE_INVALID', '模板要求字体')
    const materialized = await materializeInput(input.verified, scratch.inputDir)
    const result = await renderCard({
      lookMedia: input.lookMedia,
      recipe,
      title,
      fontFamily: family,
      inputDataUrl: materialized.dataUrl,
      scratch,
      job,
      stagePath,
      env,
      tools,
      deadline,
    })
    return {
      stagePath: result.stagePath,
      font: result.font,
      chromiumVersion: result.chromiumVersion,
      networkBlocked: result.networkBlocked,
    }
  }
  if (recipe.engine === 'ffmpeg') {
    const materialized = await materializeInput(input.verified, scratch.inputDir)
    const result = await renderFfmpeg({
      recipe,
      inputPath: materialized.path,
      scratch,
      job,
      stagePath,
      env,
      tools,
      deadline,
    })
    return {
      stagePath: result.stagePath,
      chromiumVersion: null,
      networkBlocked: [],
    }
  }
  return renderFail('RENDER_ENGINE_UNAVAILABLE', 'Remotion 运行时不可用，禁止执行')
}

export async function verifyOutputFile(input: {
  stagePath: string
  recipe: RenderRecipe
  job: SandboxJob
  tools: MediaToolDeps
  env: NodeJS.ProcessEnv
  deadline: number
}): Promise<{ summary: OutputSummary; bytes: Buffer; sha256: string }> {
  const timeoutMs = remainingMs(input.deadline, '输出校验')
  const probe = await probeMediaFile({
    path: input.stagePath,
    job: input.job,
    deps: input.tools,
    env: input.env,
    timeoutMs,
    countFrames: true,
    invalidCode: 'RENDER_OUTPUT_INVALID',
  })
  const summary = verifyOutputProbe(probe, input.recipe)
  const bytes = await readFile(input.stagePath)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  return { summary, bytes, sha256 }
}

export function verifyCleanup(scratch: SandboxScratch, stage: StageTarget): void {
  if (existsSync(scratch.root)) {
    renderFail('RENDER_FAILED', '临时目录未在渲染后清理', 'TEMP:scratch')
  }
  if (existsSync(stage.stageDir)) {
    renderFail('RENDER_FAILED', '暂存目录未在发布后清理', 'TEMP:stage')
  }
}
