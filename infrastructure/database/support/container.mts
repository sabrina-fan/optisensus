import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanitizedEnv } from './env.mts'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const composeFile = resolve(packageRoot, 'support/compose.test.yaml')
const context = process.platform === 'darwin' ? 'colima-optisensus' : 'default'

export type TestPostgres = {
  adminUrl: string
  host: string
  port: number
  project: string
  containerName: string
  stop(): Promise<void>
}

function localDockerContext(): { context: string; endpoint: string } {
  const endpoint = execFileSync(
    'docker',
    ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'],
    {
      encoding: 'utf8',
      timeout: 8000,
      env: sanitizedEnv(),
    },
  ).trim()
  assert.match(endpoint, /^(unix|npipe):\/\//, '只允许本地 Docker 套接字，拒绝远程主机')
  return { context, endpoint }
}

function composeArgs(project: string): string[] {
  return [
    '--context',
    localDockerContext().context,
    'compose',
    '--project-name',
    project,
    '--project-directory',
    packageRoot,
    '-f',
    composeFile,
  ]
}

async function compose(project: string, args: string[], env: NodeJS.ProcessEnv, timeout: number) {
  const child = spawn('docker', [...composeArgs(project), ...args], {
    cwd: packageRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout += chunk
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk
  })
  try {
    const [code, signal] = await once(child, 'close')
    if (code !== 0) {
      throw new Error(`docker compose ${args[0]} 失败 (${signal ?? code}) 项目 ${project}: ${stderr.trim()}`)
    }
    return stdout.trim()
  } finally {
    clearTimeout(timer)
  }
}

function parsePublishedPort(output: string): number {
  const match = /^127\.0\.0\.1:(\d+)$/.exec(output.split(/\r?\n/)[0]?.trim() ?? '')
  assert.ok(match, `需要绑定到 127.0.0.1 的随机端口，实际 ${output}`)
  const port = Number(match[1])
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535 && port !== 5432, `端口无效 ${port}`)
  return port
}

export async function startTestPostgres(): Promise<TestPostgres> {
  const { endpoint } = localDockerContext()
  const project = 'optisensus-base002-' + randomUUID().slice(0, 8)
  const password = randomBytes(24).toString('hex')
  const env = sanitizedEnv({ POSTGRES_PASSWORD: password })
  await compose(project, ['up', '-d', '--wait', '--wait-timeout', '90'], env, 120000)
  let stopped = false
  const stop = async () => {
    if (stopped) return
    stopped = true
    removeSignalHooks()
    await compose(project, ['down', '--volumes', '--remove-orphans', '--timeout', '5'], env, 30000)
  }
  const cleanupSync = () => {
    if (stopped) return
    try {
      execFileSync(
        'docker',
        [...composeArgs(project), 'down', '--volumes', '--remove-orphans', '--timeout', '5'],
        {
          cwd: packageRoot,
          env,
          stdio: 'ignore',
          timeout: 20000,
        },
      )
    } catch {
      // 信号退出时尽力清理，结果由下一次运行唯一项目名隔离。
    }
  }
  const onSignal = (signal: NodeJS.Signals) => {
    cleanupSync()
    process.exit(signal === 'SIGINT' ? 130 : 143)
  }
  const removeSignalHooks = () => {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  try {
    const endpointOutput = await compose(project, ['port', 'postgres', '5432'], env, 30000)
    const port = parsePublishedPort(endpointOutput)
    const host = '127.0.0.1'
    return {
      adminUrl: `postgresql://postgres:${password}@${host}:${port}/postgres`,
      host,
      port,
      project,
      containerName: `${project}-postgres-1`,
      stop,
    }
  } catch (error) {
    await stop().catch(() => undefined)
    throw error
  } finally {
    void endpoint
  }
}
