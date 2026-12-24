import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { renderFixedRecipe, type RenderManifest } from './engine.ts'
import type { RenderToolPaths } from './engine-types.ts'
import { isRenderError, renderErrorView, renderFail } from './errors.ts'
import { parseRenderApprovals } from './license.ts'
import { assertPublishPath } from './scratch.ts'

type CliOptions = {
  recipePath: string
  inputsRoot: string
  outputPath: string
  manifestPath?: string
  scratchRoot?: string
  approvalsRaw?: string
  tools: RenderToolPaths
}

const FLAG_TO_KEY: Record<string, keyof CliOptions | 'ffmpegPath' | 'ffprobePath' | 'chromiumPath'> = {
  '--recipe': 'recipePath',
  '--inputs': 'inputsRoot',
  '--output': 'outputPath',
  '--manifest': 'manifestPath',
  '--scratch': 'scratchRoot',
  '--approvals': 'approvalsRaw',
  '--ffmpeg': 'ffmpegPath',
  '--ffprobe': 'ffprobePath',
  '--chromium': 'chromiumPath',
}

function parseArgv(argv: readonly string[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === undefined || !flag.startsWith('--')) {
      renderFail('INVALID_INPUT', 'CLI 参数格式无效', `ARG:${flag ?? ''}`)
    }
    if (!(flag in FLAG_TO_KEY)) renderFail('INVALID_INPUT', '未知 CLI 参数', flag)
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) {
      renderFail('INVALID_INPUT', 'CLI 参数缺少取值', flag)
    }
    values[flag.slice(2)] = value
    index += 1
  }
  return values
}

function required(values: Record<string, string>, key: string): string {
  const value = values[key]
  if (value === undefined || value.length === 0) {
    renderFail('INVALID_INPUT', '缺少必需 CLI 参数', `--${key}`)
  }
  return value
}

function parseCliOptions(argv: readonly string[]): CliOptions {
  const values = parseArgv(argv)
  const tools: RenderToolPaths = {}
  if (values.ffmpeg !== undefined) tools.ffmpegPath = values.ffmpeg
  if (values.ffprobe !== undefined) tools.ffprobePath = values.ffprobe
  if (values.chromium !== undefined) tools.chromiumPath = values.chromium
  return {
    recipePath: resolve(required(values, 'recipe')),
    inputsRoot: resolve(required(values, 'inputs')),
    outputPath: resolve(required(values, 'output')),
    ...(values.manifest === undefined ? {} : { manifestPath: resolve(values.manifest) }),
    ...(values.scratch === undefined ? {} : { scratchRoot: resolve(values.scratch) }),
    ...(values.approvals === undefined ? {} : { approvalsRaw: values.approvals }),
    tools,
  }
}

async function readApprovals(options: CliOptions): Promise<string | undefined> {
  if (options.approvalsRaw === undefined) return process.env.OPTISENSUS_RENDER_APPROVALS
  if (options.approvalsRaw.trimStart().startsWith('{')) return options.approvalsRaw
  return readFile(resolve(options.approvalsRaw), 'utf8')
}

async function runMain(argv: readonly string[], stdout: NodeJS.WritableStream): Promise<RenderManifest> {
  const options = parseCliOptions(argv)
  const recipeText = await readFile(options.recipePath, 'utf8')
  let recipe: unknown
  try {
    recipe = JSON.parse(recipeText) as unknown
  } catch {
    return renderFail('INVALID_INPUT', '配方 JSON 无法解析', 'RECIPE:json')
  }
  const approvalsRaw = await readApprovals(options)
  let approvals
  try {
    approvals = parseRenderApprovals(approvalsRaw)
  } catch (error) {
    if (isRenderError(error)) throw error
    return renderFail('RENDER_APPROVAL_INVALID', '批准配置无法解析', 'APPROVALS:json')
  }
  if (options.manifestPath !== undefined) {
    const scratchRoot = options.scratchRoot ?? tmpdir()
    assertPublishPath(options.manifestPath, options.inputsRoot, resolve(scratchRoot))
  }
  const manifest = await renderFixedRecipe({
    recipe,
    inputsRoot: options.inputsRoot,
    outputPath: options.outputPath,
    ...(options.scratchRoot === undefined ? {} : { scratchRoot: options.scratchRoot }),
    approvals,
    tools: options.tools,
  })
  if (options.manifestPath !== undefined) {
    await mkdir(dirname(options.manifestPath), { recursive: true })
    await writeFile(options.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  }
  stdout.write(`${JSON.stringify(manifest)}\n`)
  return manifest
}

export async function runRenderCli(
  argv: readonly string[],
  stdout: NodeJS.WritableStream = process.stdout,
): Promise<number> {
  try {
    await runMain(argv, stdout)
    return 0
  } catch (error) {
    const view = isRenderError(error)
      ? renderErrorView(error)
      : { code: 'RENDER_FAILED', message: error instanceof Error ? error.message : '渲染失败' }
    process.stderr.write(`${JSON.stringify({ ok: false, error: view })}\n`)
    return 1
  }
}

const invokedPath = process.argv[1]
if (invokedPath !== undefined && import.meta.url === pathToFileURL(resolve(invokedPath)).href) {
  const code = await runRenderCli(process.argv.slice(2))
  process.exitCode = code
}
