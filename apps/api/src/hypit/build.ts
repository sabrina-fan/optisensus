import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { diagnosticOf, fail, type HypitDiagnostic } from './errors.ts'
import { renderProgramToMp4, type RenderDeps, type RenderOutputInfo } from './render.ts'
import { loadRuntime } from './runtime.ts'
import { loadSvrun, type SvrunInfo } from './svrun.ts'
import { splitRef, type RenderProgram } from './svml-model.ts'

export type BuildOptions = {
  projectDir?: string | undefined
  runtimePath?: string | undefined
  outputPath?: string | undefined
  chromiumPath?: string | undefined
  ffmpegPath?: string | undefined
  ffprobePath?: string | undefined
  timeoutMs?: number | undefined
}

type BuildSummary = {
  id: string
  targets: string[]
  failure?: string
  work: { state: 'done'; outcome: 'succeeded' | 'failed' }
  result: { state: 'succeeded' | 'failed'; outputCount: number }
}

type BuildResult = {
  format: 'hypit.cli-build@1'
  build: BuildSummary
  output: RenderOutputInfo
}

type BuildFailure = {
  ok: false
  format: 'hypit.cli-build@1'
  build: BuildSummary
  diagnostic: HypitDiagnostic
}

export type BuildOutcome = ({ ok: true } & BuildResult) | BuildFailure

function buildId(): string {
  return `bld_${Date.now().toString(36)}_${randomBytes(4).toString('hex').toUpperCase()}`
}

function assertUniqueTrackSlots(program: RenderProgram): void {
  for (const track of program.tracks) {
    const seen = new Set<string>()
    for (const clip of track.clips) {
      if (seen.has(clip.slot)) {
        fail('SVML_BUILD_FAILED', `Visual Track ${track.id} already contains ${clip.slot}.`)
      }
      seen.add(clip.slot)
    }
  }
}

function failureOutcome(
  targets: string[],
  diagnostic: HypitDiagnostic,
  producerFailure = false,
): BuildFailure {
  const failure = producerFailure
    ? `Producer @hypit/visual-track@1#append-visual-clip failed: ${diagnostic.message}`
    : diagnostic.message
  return {
    ok: false,
    format: 'hypit.cli-build@1',
    build: {
      id: buildId(),
      targets,
      failure,
      work: { state: 'done', outcome: 'failed' },
      result: { state: 'failed', outputCount: 0 },
    },
    diagnostic,
  }
}

function resolveRenderDeps(options: BuildOptions, chromePath: string | undefined): RenderDeps {
  const chromiumPath = options.chromiumPath ?? process.env.HYPIT_CHROMIUM_PATH ?? chromePath
  if (chromiumPath === undefined || chromiumPath.length === 0) {
    fail('DEPENDENCY_MISSING', '缺少渲染依赖：Chromium（--chromium）')
  }
  return {
    chromiumPath,
    ffmpegPath: options.ffmpegPath ?? 'ffmpeg',
    ffprobePath: options.ffprobePath ?? 'ffprobe',
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  }
}

function validateTargets(info: SvrunInfo): void {
  for (const target of info.targets) {
    const parsed = splitRef(target)
    if (parsed.base !== info.program.video.id || parsed.port !== 'video') {
      fail('SVML_INVALID', `SVRun 目标不存在：${target}`)
    }
  }
}

async function executeBuild(info: SvrunInfo, options: BuildOptions): Promise<RenderOutputInfo> {
  validateTargets(info)
  const runtime = loadRuntime(info.projectDir, options.runtimePath)
  assertUniqueTrackSlots(info.program)
  if (options.outputPath === undefined || options.outputPath.length === 0) {
    fail('CLI_ERROR', '缺少构建输出路径')
  }
  const deps = resolveRenderDeps(options, runtime.chromePath)
  return renderProgramToMp4(info.program, resolve(options.outputPath), deps)
}

export async function buildSvrRun(filePath: string, options: BuildOptions = {}): Promise<BuildOutcome> {
  let targets: string[] = []
  try {
    const info = loadSvrun(filePath, { projectDir: options.projectDir })
    targets = info.targets
    const output = await executeBuild(info, options)
    return {
      ok: true,
      format: 'hypit.cli-build@1',
      build: {
        id: buildId(),
        targets,
        work: { state: 'done', outcome: 'succeeded' },
        result: { state: 'succeeded', outputCount: 1 },
      },
      output,
    }
  } catch (error) {
    const diagnostic = diagnosticOf(error)
    return failureOutcome(targets, diagnostic, diagnostic.code === 'SVML_BUILD_FAILED')
  }
}
