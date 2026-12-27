import { lstatSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { resolveSandboxRuntimeConfig, SANDBOX_LIMITS } from '../render/sandbox-config.ts'
import { resolveWorkerClientConfig } from '../render/worker-config.ts'
import { createSandboxScratch, cleanupSandboxScratch } from '../render/scratch.ts'
import { renderVerified, type BuildProof } from './build.ts'
import { checkInterrupted, diagnosticOf, fail } from './errors.ts'
import { withPrivateProject, type PrivateInput, type PrivatePlan } from './private-project.ts'
export type { PrivateInput, PrivatePlan }

export function privateBuildRuntimeReady(): boolean {
  try {
    if (process.platform !== 'linux' || process.env.NODE_ENV !== 'production') return false
    if (process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER !== 'docker') return false
    const config = resolveSandboxRuntimeConfig()
    const root = process.env.OPTISENSUS_RENDER_WORK_ROOT
    if (config.driver !== 'docker' || !root || !isAbsolute(root)) return false
    const dir = lstatSync(root)
    const { socketPath } = resolveWorkerClientConfig(process.env)
    return dir.isDirectory() && (dir.mode & 0o077) === 0 && lstatSync(socketPath).isSocket()
  } catch {
    return false
  }
}

function safeError(error: unknown): never {
  const { code } = diagnosticOf(error)
  if (code === 'RENDER_TIMEOUT' || code === 'MEDIA_TIMEOUT') fail('RENDER_TIMEOUT', '构建超过时限')
  fail(code, '工程校验或执行失败')
}

export async function preparePrivateBuild(input: PrivateInput): Promise<PrivatePlan> {
  try {
    return await withPrivateProject(input, async ({ plan }) => plan)
  } catch (error) {
    return safeError(error)
  }
}

function verifyPlan(actual: PrivatePlan, expected: PrivatePlan) {
  const keys = Object.keys(actual) as (keyof PrivatePlan)[]
  if (
    !expected ||
    Object.keys(expected).length !== keys.length ||
    keys.some((key) => actual[key] !== expected[key])
  )
    fail('SOURCE_UNAUTHORIZED', '工程或冻结计划已变更')
}

async function execute(input: PrivateInput, expected: PrivatePlan, signal: AbortSignal, deadline: number) {
  return withPrivateProject(input, async ({ plan, info, project }) => {
    verifyPlan(plan, expected)
    if (!privateBuildRuntimeReady()) fail('DEPENDENCY_MISSING', '未配置受控 Linux 渲染环境')
    const scratch = await createSandboxScratch()
    try {
      const timeoutMs = deadline - Date.now()
      if (timeoutMs <= 0) fail('RENDER_TIMEOUT', '构建超过时限')
      const deps = {
        chromiumPath: 'chromium',
        ffmpegPath: 'ffmpeg',
        ffprobePath: 'ffprobe',
        signal,
        timeoutMs,
      }
      const { output, proof, bytes } = await renderVerified(info, scratch, deps, plan.projectSha256, project)
      if (proof.programSha256 !== plan.programSha256 || proof.projectVersion !== project.projectVersion)
        fail('RENDER_FAILED', '构建证明与工程不符')
      const video = {
        ...proof.video,
        hasAudio: output.hasAudio,
        audioPolicy: 'silent-aac' as const,
        chineseFonts: output.chineseFonts,
        chineseFontFamily: output.chineseFontFamily,
      }
      return { proof: { ...proof, video, outcome: 'succeeded' as const, outputCount: 1 as const }, bytes }
    } finally {
      await cleanupSandboxScratch(scratch)
    }
  })
}

export async function executePrivateBuild(
  input: PrivateInput,
  plan: PrivatePlan,
  signal: AbortSignal,
): Promise<{ proof: BuildProof; bytes: Buffer }> {
  if (!(signal instanceof AbortSignal)) fail('SOURCE_UNAUTHORIZED', '缺少执行中断信号')
  checkInterrupted(signal)
  const timeout = SANDBOX_LIMITS.maxWallClockMs
  const deadline = Date.now() + timeout
  const timer = AbortSignal.timeout(timeout)
  const combined = AbortSignal.any([signal, timer])
  try {
    const result = await execute(input, plan, combined, deadline)
    checkInterrupted(combined)
    return result
  } catch (error) {
    checkInterrupted(signal)
    if (timer.aborted || Date.now() >= deadline) fail('RENDER_TIMEOUT', '构建超过时限')
    return safeError(error)
  }
}
