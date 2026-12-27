import { execFileSync } from 'node:child_process'
import { setTimeout as backoff } from 'node:timers/promises'
import { sanitizedEnv } from './env.mts'

type Snapshot = { id: string; project: string; port: number; healthy: boolean }
type Publication = {
  project: string
  port: number
  inspect(): Snapshot
  cancelled(): boolean
  stop(): Promise<void>
  gone(id: string): boolean
}

function matches(publication: Publication, snapshot: Snapshot) {
  return (
    /^[a-f0-9]{64}$/u.test(snapshot.id) &&
    snapshot.project === publication.project &&
    snapshot.port === publication.port &&
    snapshot.healthy
  )
}

async function prepareReplacement(publication: Publication, id: string): Promise<boolean> {
  if (publication.cancelled()) return false
  const current = publication.inspect()
  if (!matches(publication, current) || current.id !== id || publication.cancelled()) return false
  await publication.stop()
  return publication.gone(id) && !publication.cancelled()
}

export function docker(...args: string[]) {
  return execFileSync('docker', ['--context', 'colima-optisensus', ...args], {
    encoding: 'utf8',
    env: sanitizedEnv(),
    timeout: 4000,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function containers(filter: string) {
  return docker('ps', '--all', '--no-trunc', '--quiet', '--filter', filter)
}

const fields = [
  '{{.Id}}',
  '{{index .Config.Labels "com.docker.compose.project"}}',
  '{{index .Config.Labels "com.docker.compose.service"}}',
  '{{.State.Health.Status}}',
  '{{range index .NetworkSettings.Ports "5432/tcp"}}{{.HostIp}}:{{.HostPort}};{{end}}',
].join('|')

export function colimaPublication(
  project: string,
  port: number,
  stop: Publication['stop'],
  cancelled: Publication['cancelled'],
) {
  const projectFilter = 'label=com.docker.compose.project=' + project
  let pinned: string | undefined
  let checking = false
  function checkOwner() {
    const id = containers(projectFilter)
    if (!/^[a-f0-9]{64}$/u.test(id) || (pinned && id !== pinned))
      throw new Error('测试 PostgreSQL 项目容器归属不一致')
    return id
  }
  function inspect() {
    checking = true
    const id = checkOwner()
    const [actual, owner, service, health, binding] = docker(
      'inspect',
      '--type',
      'container',
      '--format',
      fields,
      id,
    ).split('|')
    if (actual !== id || service !== 'postgres' || owner !== project)
      throw new Error('测试 PostgreSQL 容器身份不一致')
    pinned = id
    const mappedPort = Number(/^127\.0\.0\.1:(\d+);$/u.exec(binding ?? '')?.[1])
    const healthy = health === 'healthy' && mappedPort === port
    if (healthy) docker('exec', id, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-t', '2')
    return { id, project: owner, port: mappedPort, healthy }
  }
  return {
    project,
    port,
    stop,
    cancelled,
    inspect,
    guardCleanup() {
      if (!checking) return
      if (!pinned) throw new Error('无法确认测试 PostgreSQL 项目归属')
      checkOwner()
    },
    gone: (id: string) => containers('id=' + id) === '' && containers(projectFilter) === '',
  }
}

// Compose checks TCP inside the guest. Colima may still be publishing the loopback port.
// Retry only the read-only startup probe. Never replay migration or application queries.
function isStartingUp(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if ('code' in error) return ['ECONNREFUSED', 'ECONNRESET', '57P03'].includes(String(error.code))
  // pg reports EOF before authentication as a plain Error without an operating system error code.
  return error.message === 'Connection terminated unexpectedly'
}

export async function waitForPublishedPostgres(
  connect: () => Promise<void>,
  delay: (ms: number) => Promise<void> = backoff,
): Promise<void> {
  await probePublication(connect, undefined, delay)
}

function refused(error: unknown, port: number) {
  const failure = error as NodeJS.ErrnoException & { port: number; address: string }
  return (
    error instanceof Error &&
    failure.code === 'ECONNREFUSED' &&
    failure.syscall === 'connect' &&
    failure.port === port &&
    failure.address === '127.0.0.1'
  )
}

function trackRefusals(
  publication: Publication | undefined,
  error: unknown,
  attempt: number,
  id: string | undefined,
) {
  if (!publication || !refused(error, publication.port)) return undefined
  // A mixed sequence cannot become eligible again on a later refusal.
  if (attempt !== 0) return id
  const snapshot = publication.inspect()
  return matches(publication, snapshot) ? snapshot.id : undefined
}

// Only the initial, unleased instance can supply a publication.
export async function probePublication(
  connect: () => Promise<void>,
  publication?: Publication,
  delay: (ms: number) => Promise<void> = backoff,
): Promise<'ready' | 'replace'> {
  let id: string | undefined
  for (let attempt = 0; ; attempt++) {
    try {
      await connect()
      return 'ready'
    } catch (error) {
      if (!isStartingUp(error)) throw error
      id = trackRefusals(publication, error, attempt, id)
      if (attempt === 7) {
        if (publication && id && (await prepareReplacement(publication, id))) return 'replace'
        throw error
      }
      await delay(40 * 2 ** attempt)
    }
  }
}
