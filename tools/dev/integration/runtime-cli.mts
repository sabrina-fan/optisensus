import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { IntegrationError, isRecord, redactSecrets, validateRunId, type JsonRecord } from './safety.mts'

const CLI_TIMEOUT_MS = 60_000

export type RuntimeCliInput = {
  runtimeRoot: string
  workspace: string
  command: 'prepare' | 'cleanup' | 'inspect' | 'control' | 'health'
  runId: string
  adminUrl?: string
  redisUrl?: string
  evidence?: string
  key?: string
  value?: string
  target?: string
}

type CliState = {
  stdout: string
  stderr: string
  settled: boolean
  timer: NodeJS.Timeout | undefined
}

type CloseInput = {
  input: RuntimeCliInput
  allowFailure: boolean
  code: number
  state: CliState
  secrets: readonly string[]
  resolve: (value: { result: JsonRecord; stderr: string }) => void
  reject: (error: unknown) => void
}

function cliArgs(input: RuntimeCliInput): string[] {
  const args = [resolve(input.runtimeRoot, 'platform/scripts/integration.mjs'), input.command]
  args.push('--run-id', validateRunId(input.runId), '--workspace', resolve(input.workspace))
  if (input.command === 'prepare') {
    if (input.target !== undefined) args.push('--target', input.target)
  } else if (input.command === 'cleanup') {
    if (input.evidence !== undefined) args.push('--evidence', resolve(input.evidence))
    if (input.target !== undefined) args.push('--target', input.target)
  } else if (input.command === 'control') {
    if (input.key !== undefined) args.push('--key', input.key)
    if (input.value !== undefined) args.push('--value', input.value)
  }
  return args
}

function cliEnv(input: RuntimeCliInput): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  if (input.adminUrl !== undefined) env.INTEGRATION_ADMIN_URL = input.adminUrl
  if (input.redisUrl !== undefined) env.INTEGRATION_REDIS_URL = input.redisUrl
  return env
}

function claim(state: CliState): boolean {
  if (state.settled) return false
  state.settled = true
  if (state.timer !== undefined) clearTimeout(state.timer)
  return true
}

function parseResultLine(stdout: string, secrets: readonly string[]): unknown {
  const line = stdout.trim().split('\n').at(-1) ?? ''
  if (line.length === 0) return undefined
  try {
    return JSON.parse(redactSecrets(line, secrets)) as unknown
  } catch {
    return undefined
  }
}

function handleClose(payload: CloseInput): void {
  const { input, allowFailure, code, state, secrets, resolve: resolvePromise, reject } = payload
  const safeStderr = redactSecrets(state.stderr.trim(), secrets)
  const parsed = parseResultLine(state.stdout, secrets)
  if ((code === 0 || allowFailure) && isRecord(parsed)) {
    resolvePromise({ result: parsed, stderr: safeStderr })
    return
  }
  const tail = redactSecrets(state.stdout.trim().slice(-500), secrets)
  const detail = safeStderr.length > 0 ? safeStderr : tail
  const friendly = code === 0 ? '返回内容不合法' : `退出码 ${code}：${detail || '无输出'}`
  reject(new IntegrationError('RUNTIME_CLI_FAILED', `tc-agent-runtime ${input.command} 失败：${friendly}`))
}

function runtimeCliOutput(
  input: RuntimeCliInput,
  allowFailure = false,
): Promise<{ result: JsonRecord; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const secrets = [input.adminUrl ?? '', input.redisUrl ?? '']
    const child = spawn(process.execPath, cliArgs(input), {
      cwd: resolve(input.runtimeRoot),
      env: cliEnv(input),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const state: CliState = { stdout: '', stderr: '', settled: false, timer: undefined }
    state.timer = setTimeout(() => {
      child.kill('SIGKILL')
      if (!claim(state)) return
      reject(new IntegrationError('RUNTIME_CLI_TIMEOUT', `tc-agent-runtime 联调命令 ${input.command} 超时`))
    }, CLI_TIMEOUT_MS)
    child.stdout.on('data', (chunk: Buffer) => {
      state.stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      state.stderr += chunk.toString('utf8')
    })
    child.once('error', (error) => {
      if (!claim(state)) return
      reject(new IntegrationError('RUNTIME_CLI_FAILED', redactSecrets(error.message, secrets)))
    })
    child.once('close', (code) => {
      if (!claim(state)) return
      handleClose({
        input,
        allowFailure,
        code: code ?? 1,
        state,
        secrets,
        resolve: resolvePromise,
        reject,
      })
    })
  })
}

export async function invokeRuntimeCli(input: RuntimeCliInput): Promise<JsonRecord> {
  const { result } = await runtimeCliOutput(input)
  return result
}

export async function invokeRuntimeCliCleanup(input: RuntimeCliInput): Promise<JsonRecord> {
  const { result } = await runtimeCliOutput(input, true)
  return result
}
