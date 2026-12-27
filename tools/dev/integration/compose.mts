import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IntegrationError, assertLoopbackUrl, redactSecrets, validateRunId } from './safety.mts'

const HERE = dirname(fileURLToPath(import.meta.url))
const COMPOSE_FILE = resolve(HERE, '..', 'integration.compose.yaml')
const DOCKER_CONTEXT = 'colima-optisensus'
const COMMAND_TIMEOUT_MS = 180_000

type CommandResult = { code: number; stdout: string; stderr: string }
type SpawnSpec = {
  command: string
  args: string[]
  env?: NodeJS.ProcessEnv
  input?: string
  timeoutMs?: number
}

export type ComposeEnv = { postgresPassword: string; redisPassword: string }
export type ComposePorts = { postgresUrl: string; redisUrl: string; postgresPort: number; redisPort: number }

function composeProjectOf(runId: string): string {
  return `opti-int-${validateRunId(runId)}`
}

function runCommand(spec: SpawnSpec, secrets: readonly string[] = []): Promise<CommandResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(spec.command, spec.args, {
      env: spec.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    child.stdin.on('error', () => {
      // Docker may close stdin on an early exit. The command status is checked below.
    })
    child.stdin.end(spec.input)
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      if (settled) return
      settled = true
      reject(new IntegrationError('COMMAND_TIMEOUT', `${spec.command} 执行超时`))
    }, spec.timeoutMs ?? COMMAND_TIMEOUT_MS)
    const finish = (result: CommandResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise(result)
    }
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new IntegrationError('COMMAND_FAILED', redactSecrets(error.message, secrets)))
    })
    child.once('close', (code) => {
      finish({
        code: code ?? 1,
        stdout: redactSecrets(stdout, secrets),
        stderr: redactSecrets(stderr, secrets),
      })
    })
  })
}

async function requireDockerResult(
  spec: SpawnSpec,
  label: string,
  secrets: readonly string[] = [],
): Promise<string> {
  const result = await runCommand(spec, secrets)
  if (result.code !== 0) {
    const detail = redactSecrets(`${result.stderr}\n${result.stdout}`.trim().slice(-2000), secrets)
    throw new IntegrationError('DOCKER_COMMAND_FAILED', `${label}失败：${detail}`)
  }
  return result.stdout.trim()
}

function composeArgs(project: string, ...rest: string[]): string[] {
  return ['--context', DOCKER_CONTEXT, 'compose', '-p', project, '-f', COMPOSE_FILE, ...rest]
}

function assertDockerContextLabel(): void {
  if (DOCKER_CONTEXT !== 'colima-optisensus') {
    throw new IntegrationError('DOCKER_CONTEXT_REJECTED', '仅允许本机测试 Docker 上下文')
  }
}

function parsePortPair(text: string, kind: string): number {
  const match = /^(?:127\.0\.0\.1|localhost):(\d+)$/u.exec(text.trim())
  if (match?.[1] === undefined) {
    throw new IntegrationError('DOCKER_PORT_INVALID', `无法解析 ${kind} 的本地端口映射`)
  }
  const port = Number(match[1])
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new IntegrationError('DOCKER_PORT_INVALID', `${kind} 端口不合法`)
  }
  return port
}

function buildUrls(ports: ComposePorts): ComposePorts {
  assertLoopbackUrl(ports.postgresUrl, 'postgres')
  assertLoopbackUrl(ports.redisUrl, 'redis')
  return ports
}

export type RegisterComposeCleanup = (release: () => Promise<void>) => void

async function projectIds(project: string, owner?: string): Promise<string[]> {
  const args = [
    '--context',
    DOCKER_CONTEXT,
    'ps',
    '-aq',
    '--no-trunc',
    '--filter',
    'label=com.docker.compose.project=' + project,
  ]
  if (owner) args.push('--filter', 'label=io.optisensus.owner=' + owner)
  const output = await requireDockerResult({ command: 'docker', args, timeoutMs: 15000 }, '核对批次容器')
  const ids = output.split(/\s+/u).filter(Boolean)
  if (!ids.every((id) => /^[0-9a-f]{64}$/u.test(id))) {
    throw new IntegrationError('DOCKER_ID_INVALID', '容器标识无效，拒绝回收')
  }
  return ids
}

async function ownProject(project: string, register: RegisterComposeCleanup) {
  if ((await projectIds(project)).length) {
    throw new IntegrationError('DOCKER_PROJECT_EXISTS', '同名测试项目已存在，拒绝接管')
  }
  const owner = randomUUID()
  const labels = { 'io.optisensus.owner': owner }
  const input = JSON.stringify({ services: { postgres: { labels }, redis: { labels } } })
  let acquired: string[] | undefined
  // up may create just one service before failing. Never tear down by project name.
  register(async () => {
    const current = await projectIds(project, owner)
    const ids = current.filter((id) => !acquired || acquired.includes(id))
    if (!ids.length) return
    await requireDockerResult(
      {
        command: 'docker',
        args: ['--context', DOCKER_CONTEXT, 'rm', '--force', '--volumes', ...ids],
        timeoutMs: 30000,
      },
      '回收本批临时容器',
    )
    const remaining = await projectIds(project, owner)
    if (remaining.some((id) => ids.includes(id))) {
      throw new IntegrationError('DOCKER_CLEANUP_INCOMPLETE', '本批临时容器仍有残留')
    }
  })
  return {
    input,
    async capture() {
      acquired = await projectIds(project, owner)
      if (acquired.length !== 2) throw new IntegrationError('DOCKER_OWNER_MISMATCH', '临时容器归属不符')
    },
  }
}

export async function startComposeProject(
  runId: string,
  env: ComposeEnv,
  register?: RegisterComposeCleanup,
): Promise<ComposePorts> {
  assertDockerContextLabel()
  const project = composeProjectOf(runId)
  const owned = register ? await ownProject(project, register) : undefined
  const secrets = [env.postgresPassword, env.redisPassword]
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    POSTGRES_PASSWORD: env.postgresPassword,
    REDIS_PASSWORD: env.redisPassword,
  }
  await requireDockerResult(
    {
      command: 'docker',
      args: composeArgs(
        project,
        ...(owned ? ['-f', '-'] : []),
        'up',
        '-d',
        '--wait',
        '--wait-timeout',
        '90',
        ...(owned ? ['--no-recreate'] : []),
      ),
      ...(owned && { input: owned.input }),
      env: owned ? { ...childEnv, COMPOSE_REMOVE_ORPHANS: '0' } : childEnv,
    },
    `启动临时测试数据容器 ${project}`,
    secrets,
  )
  await owned?.capture()
  const postgresPort = parsePortPair(
    await requireDockerResult(
      { command: 'docker', args: composeArgs(project, 'port', 'postgres', '5432'), env: childEnv },
      '读取 PostgreSQL 端口',
      secrets,
    ),
    'PostgreSQL',
  )
  const redisPort = parsePortPair(
    await requireDockerResult(
      { command: 'docker', args: composeArgs(project, 'port', 'redis', '6379'), env: childEnv },
      '读取 Redis 端口',
      secrets,
    ),
    'Redis',
  )
  const postgresUrl = `postgresql://postgres:${encodeURIComponent(env.postgresPassword)}@127.0.0.1:${postgresPort}/postgres`
  const redisUrl = `redis://:${encodeURIComponent(env.redisPassword)}@127.0.0.1:${redisPort}/0`
  return buildUrls({ postgresUrl, redisUrl, postgresPort, redisPort })
}

export async function stopComposeProject(runId: string, env?: ComposeEnv): Promise<void> {
  assertDockerContextLabel()
  const project = composeProjectOf(runId)
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    POSTGRES_PASSWORD: env?.postgresPassword ?? 'compose-down-placeholder',
    REDIS_PASSWORD: env?.redisPassword ?? 'compose-down-placeholder',
  }
  await requireDockerResult(
    {
      command: 'docker',
      args: composeArgs(project, 'down', '--volumes', '--remove-orphans', '--timeout', '5'),
      env: childEnv,
    },
    `停止临时测试数据容器 ${project}`,
  )
}
