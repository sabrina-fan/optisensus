import { existsSync, realpathSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { renderFail } from './errors.ts'

export type SandboxScratch = {
  root: string
  inputDir: string
  workDir: string
  outputDir: string
  tmpDir: string
  homeDir: string
  configDir: string
  cacheDir: string
  profileDir: string
  framesDir: string
  stageDir: string
}

export function renderScratchBase(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.OPTISENSUS_RENDER_WORK_ROOT?.trim()
  if (raw === undefined || raw.length === 0) return resolve(tmpdir())
  if (!isAbsolute(raw) || /[\0\r\n]/u.test(raw)) {
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作根目录配置不合法', 'CONFIG:OPTISENSUS_RENDER_WORK_ROOT')
  }
  return resolve(raw)
}

export async function createRenderWorkRoot(prefix: string): Promise<string> {
  const base = renderScratchBase()
  await mkdir(base, { recursive: true })
  return mkdtemp(join(base, prefix))
}

export async function createSandboxScratch(scratchRoot?: string): Promise<SandboxScratch> {
  const base = resolve(scratchRoot ?? renderScratchBase())
  await mkdir(base, { recursive: true })
  const root = await mkdtemp(join(base, 'render-job-'))
  const scratch: SandboxScratch = {
    root,
    inputDir: join(root, 'input'),
    workDir: join(root, 'work'),
    outputDir: join(root, 'output'),
    tmpDir: join(root, 'tmp'),
    homeDir: join(root, 'home'),
    configDir: join(root, 'config'),
    cacheDir: join(root, 'cache'),
    profileDir: join(root, 'profile'),
    framesDir: join(root, 'frames'),
    stageDir: join(root, 'stage'),
  }
  for (const dir of [
    scratch.inputDir,
    scratch.workDir,
    scratch.outputDir,
    scratch.tmpDir,
    scratch.homeDir,
    scratch.configDir,
    scratch.cacheDir,
    scratch.profileDir,
    scratch.framesDir,
    scratch.stageDir,
  ]) {
    await mkdir(dir, { recursive: true, mode: 0o700 })
  }
  return scratch
}

export async function cleanupSandboxScratch(scratch: SandboxScratch): Promise<void> {
  await rm(scratch.root, { recursive: true, force: true, maxRetries: 3 })
  if (existsSync(scratch.root)) {
    renderFail('RENDER_FAILED', '临时目录清理失败', 'SCRATCH_CLEANUP')
  }
}

export function isInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export type StageTarget = {
  stageDir: string
  stagePath: string
  outputPath: string
  publish(): Promise<void>
  cleanup(): Promise<void>
}

export async function publishStagedFile(stagePath: string, outputPath: string): Promise<void> {
  const parent = dirname(outputPath)
  await mkdir(parent, { recursive: true })
  try {
    await rename(stagePath, outputPath)
    return
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code !== 'EXDEV') throw error
  }
  const temp = join(parent, `.render-publish-${process.pid}-${randomBytes(4).toString('hex')}`)
  try {
    await copyFile(stagePath, temp)
    await rename(temp, outputPath)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

export type StageTargetOptions = {
  stageRoot?: string
}

export async function createStageTarget(
  outputPath: string,
  options: StageTargetOptions = {},
): Promise<StageTarget> {
  const output = resolve(outputPath)
  await mkdir(dirname(output), { recursive: true })
  const base = options.stageRoot === undefined ? dirname(output) : resolve(options.stageRoot)
  await mkdir(base, { recursive: true })
  const stageDir = await mkdtemp(join(base, '.render-stage-'))
  const stagePath = join(stageDir, 'output.mp4')
  return {
    stageDir,
    stagePath,
    outputPath: output,
    async publish() {
      await publishStagedFile(stagePath, output)
      await rm(stageDir, { recursive: true, force: true })
    },
    async cleanup() {
      await rm(stageDir, { recursive: true, force: true })
    },
  }
}

function realPathFor(target: string): string {
  const resolved = resolve(target)
  const missing: string[] = []
  let current = resolved
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) break
    missing.unshift(basename(current))
    current = parent
  }
  let base: string
  try {
    base = realpathSync(current)
  } catch {
    base = current
  }
  return resolve(base, ...missing)
}

export function assertPublishPath(outputPath: string, inputsRoot: string, scratchRoot?: string): string {
  if (typeof outputPath !== 'string' || outputPath.length === 0 || outputPath.includes('\0')) {
    renderFail('RENDER_PATH_FORBIDDEN', '输出路径不合法', 'PATH:output')
  }
  if (!isAbsolute(outputPath)) {
    renderFail('RENDER_PATH_FORBIDDEN', '输出路径必须为绝对路径', 'PATH:output.absolute')
  }
  const output = resolve(outputPath)
  const realOutput = realPathFor(output)
  if (isInsideRoot(inputsRoot, output) || isInsideRoot(realPathFor(inputsRoot), realOutput)) {
    renderFail('RENDER_PATH_FORBIDDEN', '输出路径不得位于输入目录内', 'PATH:output.inputs-root')
  }
  if (
    scratchRoot !== undefined &&
    (isInsideRoot(scratchRoot, output) || isInsideRoot(realPathFor(scratchRoot), realOutput))
  ) {
    renderFail('RENDER_PATH_FORBIDDEN', '输出路径不得位于临时目录内', 'PATH:output.scratch-root')
  }
  return output
}
