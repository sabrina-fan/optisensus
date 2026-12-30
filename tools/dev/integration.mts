#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  IntegrationError,
  redactSecrets,
  validateRunId,
  validateTarget,
  type JsonRecord,
} from './integration/safety.mts'

type Options = Record<string, string | true>

const VALUE_OPTIONS = new Set([
  'run-id',
  'workspace',
  'evidence',
  'target',
  'runtime-root',
  'repo-root',
  'workdir',
  'evidence-dir',
])
const FLAG_OPTIONS = new Set(['help', 'skip-browser'])

function usage(): string {
  return [
    '用法: node tools/dev/integration.mts <command> [options]',
    '命令:',
    '  prepare --run-id <id> --workspace <dir>   准备本地合成仓库、临时数据服务与两仓夹具',
    '  seed    --run-id <id> --workspace <dir>   幂等重跑种子（同 testRunId 不重复造数）',
    '  start   --run-id <id> --workspace <dir>   后台启动该批服务（按数据服务->API->Worker->Web）',
    '  stop    --run-id <id> --workspace <dir>   停止该批后台服务进程',
    '  down    --run-id <id> --workspace <dir>   停止服务并删除该批临时数据容器',
    '  inspect --run-id <id> --workspace <dir>   核对残余记录、文件、队列与控制数据',
    '  verify  --run-id <id> --workspace <dir>   核对服务版本、就绪、授权与测试存储',
    '  cleanup --run-id <id> --workspace <dir> --evidence <file>',
    '                                            先校验证据的 testRunId，再清理本次运行（可重复执行）',
    '  preflight                                 复用 pnpm run doctor、pnpm test:contract 与构建产物检查',
    '  run [--run-id <base>] [--workdir <dir>] [--evidence-dir <dir>] [--skip-browser]',
    '                                            一键跑两批隔离环境、浏览器联调、模拟供应商、留证与两次清理',
    '通用选项:',
    '  --target local-synthetic                  仅允许本机合成目标，误指生产立即拒绝',
    '  --runtime-root <dir>                      默认自动查找同级 tc-agent-runtime 或 OPTISENSUS_RUNTIME_ROOT',
    '  --repo-root <dir>                         默认本仓库根目录',
    '  --help                                    显示帮助',
  ].join('\n')
}

function toCamel(key: string): string {
  return key.replace(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase())
}

function optionRaw(token: string): { rawKey: string; inlineValue: string | undefined } {
  if (!token.startsWith('--')) {
    throw new IntegrationError('ARGUMENT_INVALID', `无法识别的参数：${token.slice(0, 40)}`)
  }
  const body = token.slice(2)
  const equalIndex = body.indexOf('=')
  return {
    rawKey: equalIndex === -1 ? body : body.slice(0, equalIndex),
    inlineValue: equalIndex === -1 ? undefined : body.slice(equalIndex + 1),
  }
}

function optionValue(
  rest: readonly string[],
  index: number,
  inlineValue: string | undefined,
  rawKey: string,
): { value: string; advance: boolean } {
  if (inlineValue !== undefined) return { value: inlineValue, advance: false }
  const value = rest[index + 1]
  if (value === undefined || value.startsWith('--')) {
    throw new IntegrationError('ARGUMENT_INVALID', `选项 --${rawKey} 缺少取值`)
  }
  return { value, advance: true }
}

function parseArgs(argv: string[]): { command: string | undefined; options: Options } {
  const [command, ...rest] = argv
  const options: Options = {}
  if (command === '--help' || command === '-h') return { command: undefined, options: { help: true } }
  for (let index = 0; index < rest.length; index += 1) {
    const { rawKey, inlineValue } = optionRaw(rest[index] ?? '')
    if (FLAG_OPTIONS.has(rawKey)) {
      options[toCamel(rawKey)] = true
      continue
    }
    if (!VALUE_OPTIONS.has(rawKey)) {
      throw new IntegrationError('ARGUMENT_INVALID', `未知选项 --${rawKey.slice(0, 40)}`)
    }
    const parsed = optionValue(rest, index, inlineValue, rawKey)
    options[toCamel(rawKey)] = parsed.value
    if (parsed.advance) index += 1
  }
  return { command, options }
}

function stringOption(options: Options, key: string): string | undefined {
  const value = options[key]
  return typeof value === 'string' ? value : undefined
}

function repoRootOf(options: Options): string {
  return resolve(stringOption(options, 'repoRoot') ?? resolve(import.meta.dirname, '../..'))
}

function runtimeRootOf(options: Options, repoRoot: string): string {
  const configured = stringOption(options, 'runtimeRoot') ?? process.env.OPTISENSUS_RUNTIME_ROOT
  if (configured !== undefined) return resolve(configured)
  const sibling = resolve(repoRoot, '..', 'tc-agent-runtime')
  const worktree = resolve(repoRoot, '..', '..', 'tc-agent-runtime', 'base-008')
  if (existsSync(sibling)) return sibling
  return existsSync(worktree) ? worktree : sibling
}

function commandInput(options: Options, repoRoot: string, runtimeRoot: string) {
  return {
    runId: stringOption(options, 'runId'),
    workspace: stringOption(options, 'workspace'),
    repoRoot,
    runtimeRoot,
    target: stringOption(options, 'target'),
  }
}

type BatchInput = ReturnType<typeof commandInput>

async function dispatchBatch(command: string, input: BatchInput): Promise<JsonRecord | undefined> {
  if (!isBatchCommand(command)) return undefined
  // 拒绝无效批次后再加载数据库、认证及浏览器运行时。
  validateRunId(input.runId)
  const commands = await import('./integration/cli-ops.mts')
  return commands[batchCommands[command]](input)
}

const batchCommands = {
  prepare: 'prepareCommand',
  seed: 'seedCommand',
  start: 'startCommand',
  stop: 'stopCommand',
  down: 'downCommand',
  inspect: 'inspectCommand',
  verify: 'verifyCommand',
} as const

function isBatchCommand(command: string): command is keyof typeof batchCommands {
  return Object.hasOwn(batchCommands, command)
}

async function dispatchSpecial(
  command: string,
  options: Options,
  repoRoot: string,
  runtimeRoot: string,
): Promise<JsonRecord> {
  if (command === 'cleanup') {
    const raw = stringOption(options, 'evidence')
    const { cleanupCommand } = await import('./integration/cli-ops.mts')
    return cleanupCommand({
      ...commandInput(options, repoRoot, runtimeRoot),
      evidencePath: raw === undefined ? '' : resolve(raw),
    })
  }
  if (command === 'preflight') {
    const { runPreflight } = await import('./integration/preflight.mts')
    const { preflightRecord } = await import('./integration/run-evidence.mts')
    return preflightRecord(await runPreflight(repoRoot, runtimeRoot))
  }
  if (command === 'run') {
    const { runIntegration } = await import('./integration/run.mts')
    return runIntegration({
      repoRoot,
      runtimeRoot,
      workdir: stringOption(options, 'workdir'),
      evidenceDir: stringOption(options, 'evidenceDir'),
      baseRunId: stringOption(options, 'runId'),
      target: stringOption(options, 'target'),
      skipBrowser: options.skipBrowser === true,
    })
  }
  throw new IntegrationError('COMMAND_INVALID', `未知子命令：${command.slice(0, 40)}\n${usage()}`)
}

async function dispatch(
  command: string,
  options: Options,
  repoRoot: string,
  runtimeRoot: string,
): Promise<JsonRecord> {
  const handled = await dispatchBatch(command, commandInput(options, repoRoot, runtimeRoot))
  if (handled !== undefined) return handled
  return dispatchSpecial(command, options, repoRoot, runtimeRoot)
}

async function main(): Promise<void> {
  const { command, options } = parseArgs(process.argv.slice(2))
  if (command === undefined || options.help === true) {
    console.log(usage())
    return
  }
  if (command !== 'preflight') validateTarget(stringOption(options, 'target'))
  const repoRoot = repoRootOf(options)
  const runtimeRoot = runtimeRootOf(options, repoRoot)
  const result = await dispatch(command, options, repoRoot, runtimeRoot)
  console.log(JSON.stringify(result))
  if (result.status === 'failed') process.exitCode = 1
}

try {
  await main()
} catch (error) {
  const code = error instanceof IntegrationError ? error.code : 'INTEGRATION_FAILED'
  const raw = error instanceof Error ? error.message : String(error)
  const message = redactSecrets(raw).slice(0, 1000)
  console.error(JSON.stringify({ status: 'failed', code, message }))
  process.exitCode = 1
}
