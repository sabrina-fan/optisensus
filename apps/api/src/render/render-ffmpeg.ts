import { renderFail } from './errors.ts'
import { assertVideoInputUsable, probeMediaFile, type MediaToolDeps } from './media.ts'
import { runSandboxCommand } from './process.ts'
import type { RenderRecipe } from './recipe.ts'
import type { SandboxJob } from './sandbox-types.ts'
import type { SandboxScratch } from './scratch.ts'

export type FfmpegRenderInput = {
  recipe: RenderRecipe
  inputPath: string
  scratch: SandboxScratch
  stagePath: string
  env: NodeJS.ProcessEnv
  tools: MediaToolDeps
  deadline: number
  job: SandboxJob
}

export type FfmpegRenderOutput = {
  stagePath: string
}

function remainingMs(deadline: number): number {
  const remaining = deadline - Date.now()
  if (remaining <= 0) renderFail('RENDER_TIMEOUT', '渲染超过时限')
  return remaining
}

function videoFilter(recipe: RenderRecipe): string {
  const { width, height, fps } = recipe.output
  return (
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps}`
  )
}

function ffmpegRecipeArgs(recipe: RenderRecipe, inputPath: string, stagePath: string): string[] {
  const duration = (recipe.output.frames / recipe.output.fps).toFixed(6)
  const silent = recipe.audio.mode === 'silent'
  return [
    '-y',
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-i',
    inputPath,
    ...(silent ? ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000'] : []),
    '-map',
    '0:v:0',
    '-map',
    silent ? '1:a:0' : '0:a:0',
    '-vf',
    videoFilter(recipe),
    '-r',
    String(recipe.output.fps),
    '-frames:v',
    String(recipe.output.frames),
    '-t',
    duration,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '1',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    stagePath,
  ]
}

export async function renderFfmpeg(input: FfmpegRenderInput): Promise<FfmpegRenderOutput> {
  const probe = await probeMediaFile({
    path: input.inputPath,
    deps: input.tools,
    job: input.job,
    env: input.env,
    timeoutMs: remainingMs(input.deadline),
    countFrames: false,
    invalidCode: 'RENDER_INPUT_MISMATCH',
  })
  assertVideoInputUsable(probe, input.recipe)
  const stagePath = input.stagePath
  await runSandboxCommand({
    command: input.tools.ffmpegPath,
    toolRole: 'ffmpeg',
    args: ffmpegRecipeArgs(input.recipe, input.inputPath, stagePath),
    env: input.env,
    timeoutMs: remainingMs(input.deadline),
    label: 'ffmpeg 固定配方转码',
    job: input.job,
    missingCode: 'RENDER_DEPENDENCY_MISSING',
    timeoutCode: 'RENDER_TIMEOUT',
    failureCode: 'RENDER_FAILED',
  })
  return { stagePath }
}
