import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IntegrationError, redactSecrets, validateRunId } from '../integration/safety.mts'

const HERE = dirname(fileURLToPath(import.meta.url))
const COMPOSE_FILE = resolve(HERE, 'compose.yaml')
const DOCKER_CONTEXT = 'colima-optisensus'
const COMMAND_TIMEOUT_MS = 180_000

export type RecoveryComposePorts = {
  readonly postgresPort: number
  readonly redisPort: number
}

export type RecoveryComposeSecrets = {
  readonly postgresPassword: string
  readonly redisPassword: string
}

type CommandResult = { code: number; stdout: string; stderr: string }

type SpawnSpec = {
  readonly args: string[]
  readonly env: NodeJS.ProcessEnv
  readonly timeoutMs?: number
}

function runDocker(spec: SpawnSpec, secrets: readonly string[]): Promise<CommandResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('docker', spec.args, {
      env: spec.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      if (settled) return
      settled = true
      reject(new IntegrationError('DOCKER_TIMEOUT', 'docker compose 执行超时'))
    }, spec.timeoutMs ?? COMMAND_TIMEOUT_MS)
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
      reject(new IntegrationError('DOCKER_FAILED', redactSecrets(error.message, secrets)))
    })
    child.once('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({
        code: code ?? 1,
        stdout: redactSecrets(stdout, secrets),
        stderr: redactSecrets(stderr, secrets),
      })
    })
  })
}

function composeProject(runId: string): string {
  return `opti-rec-${validateRunId(runId)}`
}

function composeArgs(runId: string, ...rest: string[]): string[] {
  if (DOCKER_CONTEXT !== 'colima-optisensus') {
    throw new IntegrationError('DOCKER_CONTEXT_REJECTED', '仅允许本机测试 Docker 上下文')
  }
  return ['--context', DOCKER_CONTEXT, 'compose', '-p', composeProject(runId), '-f', COMPOSE_FILE, ...rest]
}

function commandEnv(ports: RecoveryComposePorts, passwords: RecoveryComposeSecrets): NodeJS.ProcessEnv {
  for (const port of [ports.postgresPort, ports.redisPort]) {
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
      throw new IntegrationError('COMPOSE_PORT_INVALID', '临时数据服务端口不合法')
    }
  }
  return {
    ...process.env,
    POSTGRES_PASSWORD: passwords.postgresPassword,
    REDIS_PASSWORD: passwords.redisPassword,
    POSTGRES_PORT: String(ports.postgresPort),
    REDIS_PORT: String(ports.redisPort),
  }
}

async function requireOk(
  runId: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  label: string,
  secrets: readonly string[],
): Promise<string> {
  const result = await runDocker({ args: composeArgs(runId, ...args), env }, secrets)
  if (result.code !== 0) {
    const detail = `${result.stderr}\n${result.stdout}`.trim().slice(-2000)
    throw new IntegrationError('COMPOSE_COMMAND_FAILED', `${label}失败：${detail}`)
  }
  return result.stdout.trim()
}

export async function startRecoveryCompose(
  runId: string,
  ports: RecoveryComposePorts,
  passwords: RecoveryComposeSecrets,
): Promise<void> {
  const secrets = [passwords.postgresPassword, passwords.redisPassword]
  await requireOk(
    runId,
    ['up', '-d', '--wait', '--wait-timeout', '90'],
    commandEnv(ports, passwords),
    '启动持久卷临时数据容器',
    secrets,
  )
}

export async function restartRecoveryCompose(
  runId: string,
  ports: RecoveryComposePorts,
  passwords: RecoveryComposeSecrets,
): Promise<void> {
  const secrets = [passwords.postgresPassword, passwords.redisPassword]
  const env = commandEnv(ports, passwords)
  await requireOk(runId, ['restart', 'postgres', 'redis'], env, '重启持久卷临时数据容器', secrets)
  await requireOk(
    runId,
    ['up', '-d', '--wait', '--wait-timeout', '90'],
    env,
    '等待重启后数据容器就绪',
    secrets,
  )
}

export async function downRecoveryCompose(
  runId: string,
  ports: RecoveryComposePorts,
  passwords: RecoveryComposeSecrets,
  removeVolumes: boolean,
): Promise<void> {
  const secrets = [passwords.postgresPassword, passwords.redisPassword]
  const args = ['down', '--remove-orphans', '--timeout', '10']
  if (removeVolumes) args.push('--volumes')
  await requireOk(
    runId,
    args,
    commandEnv(ports, passwords),
    removeVolumes ? '停止并清理临时数据容器与卷' : '停止临时数据容器并保留卷',
    secrets,
  )
}

function linesOf(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

export async function listRecoveryComposeContainers(
  runId: string,
  ports: RecoveryComposePorts,
  passwords: RecoveryComposeSecrets,
): Promise<string[]> {
  const output = await requireOk(runId, ['ps', '-q'], commandEnv(ports, passwords), '列出临时数据容器', [
    passwords.postgresPassword,
    passwords.redisPassword,
  ])
  return linesOf(output)
}

export async function inspectRecoveryComposeResources(
  runId: string,
  ports: RecoveryComposePorts,
  passwords: RecoveryComposeSecrets,
): Promise<{ containers: string[]; volumes: string[]; networks: string[] }> {
  const project = composeProject(runId)
  const label = `label=com.docker.compose.project=${project}`
  const env = commandEnv(ports, passwords)
  const secrets = [passwords.postgresPassword, passwords.redisPassword]
  const list = async (kind: 'ps' | 'volume' | 'network', extra: string[]): Promise<string[]> => {
    const result = await runDocker({ args: ['--context', DOCKER_CONTEXT, ...extra], env }, secrets)
    if (result.code !== 0) {
      throw new IntegrationError('DOCKER_INSPECT_FAILED', `检查临时资源失败（${kind}）`)
    }
    return linesOf(result.stdout)
  }
  const containers = await list('ps', ['ps', '-a', '--filter', label, '--format', '{{.ID}}'])
  const volumes = await list('volume', ['volume', 'ls', '-q', '--filter', label])
  const networks = await list('network', ['network', 'ls', '-q', '--filter', label])
  return { containers, volumes, networks }
}
