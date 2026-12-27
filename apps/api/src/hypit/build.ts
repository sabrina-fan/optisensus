import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { resolveTools } from '../render/engine-support.ts'
import { buildSandboxEnv } from '../render/sandbox-policy.ts'
import { createSandboxJob } from '../render/sandbox-runtime.ts'
import {
  createSandboxScratch,
  cleanupSandboxScratch,
  publishStagedFile,
  type SandboxScratch,
} from '../render/scratch.ts'
import {
  destination,
  digest,
  programDigest,
  readRegular,
  stageProject,
  verifiedEntries,
  type ProjectFiles,
} from './build-files.ts'
import { frameTimestamps } from './media-core.ts'
import { checkInterrupted, diagnosticOf, fail, type HypitDiagnostic } from './errors.ts'
import { renderProgramToMp4, type RenderDeps, type RenderOutputInfo } from './render.ts'
import { loadRuntime } from './runtime.ts'
import { loadSvrun, type SvrunInfo } from './svrun.ts'
import { splitRef, type RenderProgram } from './svml-model.ts'

export type BuildProject = {
  workspaceId: string
  ownerNamespace: string
  projectId: string
  projectVersion: number
}

export type BuildProof = {
  outcome?: 'succeeded'
  outputCount?: 1
  projectVersion?: number
  buildId: string
  projectSha256: string
  programSha256: string
  targets: string[]
  video: Pick<
    RenderOutputInfo,
    'sha256' | 'bytes' | 'width' | 'height' | 'frameCount' | 'frameRate' | 'durationSeconds'
  > & {
    hasAudio?: boolean
    audioPolicy?: 'silent-aac'
    chineseFonts?: string[]
    chineseFontFamily?: string
  }
}

export type BuildOptions = {
  project?: BuildProject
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
  proof: BuildProof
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
  return `bld_${Date.now().toString(36)}_${randomBytes(16).toString('hex').toUpperCase()}`
}

export function assertUniqueTrackSlots(program: RenderProgram): void {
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

type RecordOfBuild = { inputs: ProjectFiles; scope: string; proof: BuildProof }

// Only successful publication can issue a record. Never retain a caller-owned object.
const builds = new Map<string, RecordOfBuild>()
const building = new Set<string>()

export function scopeOf(project: BuildProject | undefined) {
  if (project === undefined) return ''
  const { workspaceId, ownerNamespace, projectId, projectVersion } = project
  const ids = [workspaceId, ownerNamespace, projectId]
  if (
    !ids.every((id) => typeof id === 'string' && id.trim()) ||
    !Number.isSafeInteger(projectVersion) ||
    projectVersion < 1
  )
    fail('SOURCE_UNAUTHORIZED', '工程身份或版本不合法')
  return JSON.stringify([...ids, projectVersion])
}

export function requireBuild(path: string, project?: BuildProject, id?: string) {
  const record = builds.get(path)
  if (!record || building.has(path) || record.scope !== scopeOf(project))
    fail('SOURCE_UNAUTHORIZED', '未找到该工程的成功构建')
  if ((project !== undefined || id !== undefined) && record.proof.buildId !== id)
    fail('SOURCE_UNAUTHORIZED', '构建版本不匹配')
  return structuredClone(record)
}

async function checkFrames(
  scratch: SandboxScratch,
  output: RenderOutputInfo,
  program: RenderProgram,
  deps: RenderDeps,
  deadline: number,
) {
  const timeoutMs = deadline - Date.now()
  if (timeoutMs <= 0) fail('RENDER_TIMEOUT', '渲染超过时限')
  const times = await frameTimestamps(output.path, {
    ...resolveTools(deps),
    timeoutMs,
    sandbox: { job: createSandboxJob(scratch), env: buildSandboxEnv(scratch) },
  })
  const fps = program.clock.frameRate
  const { frameCount } = program.timeline
  if (times.length !== frameCount || times.some((time, i) => Math.abs(time - i / fps) > 0.001))
    fail('RENDER_FAILED', '成片帧数或时间戳与编译结果不一致')
  if (
    !output.hasAudio ||
    output.frameRate !== fps ||
    Math.abs(output.durationSeconds - frameCount / fps) > 0.001
  )
    fail('RENDER_FAILED', '成片音轨、帧率或时长与编译结果不一致')
  checkInterrupted(deps.signal)
  const bytes = readRegular(output.path, output.bytes)
  if (bytes.length !== output.bytes || digest(bytes) !== output.sha256)
    fail('RENDER_FAILED', '成片内容已变更')
  return { bytes, frameCount: times.length }
}

function proofOf(
  output: RenderOutputInfo,
  info: SvrunInfo,
  projectSha256: string,
  project?: BuildProject,
): BuildProof {
  const { sha256, bytes, frameRate, frameCount, width, height, durationSeconds } = output
  return {
    ...(project ? { projectVersion: project.projectVersion } : {}),
    buildId: buildId(),
    projectSha256,
    programSha256: programDigest(info.program, info.targets),
    targets: info.targets,
    video: { sha256, bytes, frameRate, frameCount, width, height, durationSeconds },
  }
}

export async function renderVerified(
  info: SvrunInfo,
  scratch: SandboxScratch,
  deps: RenderDeps,
  projectSha256: string,
  project?: BuildProject,
) {
  const deadline = Date.now() + (deps.timeoutMs ?? 120000)
  checkInterrupted(deps.signal)
  const rendered = await renderProgramToMp4(info.program, resolve(scratch.inputDir, 'final.mp4'), deps)
  checkInterrupted(deps.signal)
  const { frameCount, bytes } = await checkFrames(scratch, rendered, info.program, deps, deadline)
  const output = { ...rendered, frameCount }
  const proof = proofOf(output, info, projectSha256, project)
  return { output, proof, bytes }
}

async function executeBuild(
  info: SvrunInfo,
  options: BuildOptions,
  scratch: SandboxScratch,
  snapshot: ReturnType<typeof stageProject>,
): Promise<BuildResult> {
  validateTargets(info)
  const { inputs, projectSha256 } = snapshot
  const runtime = loadRuntime(info.projectDir, inputs.runtime)
  assertUniqueTrackSlots(info.program)
  if (!options.outputPath) fail('CLI_ERROR', '缺少构建输出路径')
  const path = destination(inputs.projectDir, options.outputPath, '.mp4')
  const scope = scopeOf(options.project)
  const deps = resolveRenderDeps(options, scope ? undefined : runtime.chromePath)
  await mkdir(dirname(path), { recursive: true })
  const { output: rendered, proof } = await renderVerified(
    info,
    scratch,
    deps,
    projectSha256,
    options.project,
  )
  const output = { ...rendered, path }
  verifiedEntries(inputs, projectSha256)
  destination(inputs.projectDir, path, '.mp4')
  await publishStagedFile(rendered.path, path)
  if (builds.size >= 128) builds.delete(builds.keys().next().value!)
  builds.set(path, structuredClone({ inputs, scope, proof }))
  return {
    format: 'hypit.cli-build@1',
    build: {
      id: proof.buildId,
      targets: info.targets,
      work: { state: 'done', outcome: 'succeeded' },
      result: { state: 'succeeded', outputCount: 1 },
    },
    output,
    proof,
  }
}

export async function buildSvrRun(filePath: string, options: BuildOptions = {}): Promise<BuildOutcome> {
  let targets: string[] = []
  const path = resolve(options.outputPath ?? '')
  if (building.has(path)) return failureOutcome([], { code: 'SVML_BUILD_FAILED', message: '目标正在构建' })
  building.add(path)
  builds.delete(path)
  try {
    const trusted = structuredClone(options)
    const scratch = await createSandboxScratch()
    try {
      const snapshot = stageProject(filePath, trusted.projectDir, trusted.runtimePath, scratch.workDir)
      const info = loadSvrun(snapshot.run, { projectDir: scratch.workDir })
      targets = info.targets
      const result = await executeBuild(info, trusted, scratch, snapshot)
      return { ok: true, ...result }
    } finally {
      await cleanupSandboxScratch(scratch)
    }
  } catch (error) {
    builds.delete(path)
    const diagnostic = diagnosticOf(error)
    return failureOutcome(targets, diagnostic, diagnostic.code === 'SVML_BUILD_FAILED')
  } finally {
    building.delete(path)
  }
}
