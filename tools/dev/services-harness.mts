import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'

export async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise<void>((resolve) => server.close(() => resolve()))
  if (!port) throw new Error('无法分配本地端口')
  return port
}

export type RunningProcess = {
  child: ChildProcess
  output: () => string
  stop: () => Promise<void>
}

export type StartOptions = {
  args: string[]
  cwd: string
  env: (port: number) => NodeJS.ProcessEnv
  health: (port: number) => string
  label: string
  timeoutMs?: number
}

export function businessApiArgs(args: readonly string[]): string[] {
  const targetsBusinessApi = args.some((arg) => arg.replaceAll('\\', '/').endsWith('/apps/api/dist/main.js'))
  if (!targetsBusinessApi || args.includes('--conditions=production')) return [...args]
  return ['--conditions=production', ...args]
}

export function startProcess(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): RunningProcess {
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let text = ''
  child.stdout?.on('data', (chunk: Buffer) => {
    text += chunk.toString()
  })
  child.stderr?.on('data', (chunk: Buffer) => {
    text += chunk.toString()
  })
  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
    try {
      await once(child, 'exit')
    } finally {
      clearTimeout(timer)
    }
  }
  return { child, output: () => text, stop }
}

function reason(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export async function waitForHttp(
  url: string,
  timeoutMs: number,
  running?: Pick<RunningProcess, 'child'>,
): Promise<Response> {
  const deadline = Date.now() + timeoutMs
  let last: unknown
  while (Date.now() < deadline) {
    if (running && (running.child.exitCode !== null || running.child.signalCode !== null)) {
      throw new Error(
        `进程已退出（code=${String(running.child.exitCode)} signal=${String(running.child.signalCode)}）`,
      )
    }
    try {
      const response = await fetch(url)
      if (response.ok) return response
      last = new Error(`HTTP ${response.status}`)
    } catch (error) {
      last = error
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`等待 ${url} 超时：${reason(last)}`)
}

export async function startOnPort(port: number, options: StartOptions): Promise<RunningProcess> {
  const running = startProcess(process.execPath, businessApiArgs(options.args), {
    cwd: options.cwd,
    env: options.env(port),
  })
  try {
    await waitForHttp(options.health(port), options.timeoutMs ?? 15000, running)
    return running
  } catch (error) {
    const output = running.output()
    await running.stop().catch(() => undefined)
    const detail = output ? `${reason(error)}\n${output}` : reason(error)
    throw new Error(`${options.label} 启动失败：${detail}`, { cause: error })
  }
}

export async function startOnFreePort(
  options: StartOptions,
  attempts = 3,
): Promise<{ running: RunningProcess; port: number }> {
  let last: unknown
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const port = await freePort()
    try {
      return { running: await startOnPort(port, options), port }
    } catch (error) {
      last = error
    }
  }
  throw last instanceof Error ? last : new Error(reason(last))
}
