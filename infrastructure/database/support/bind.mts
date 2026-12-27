import { docker } from './publication.mts'

const daemon = 'Error response from daemon: '
const networking =
  'failed to set up container networking: driver failed programming external connectivity on endpoint '
const fullId = /^[a-f0-9]{64}$/u

// Only the exact Compose creation sequence for this attempt qualifies. In
// particular, a reused container or a second daemon error must fail closed.
export function bindFailure(project: string, port: number, stderr: string) {
  const name = project + '-postgres-1'
  const lines = stderr
    .trim()
    .split(/\r?\n/u)
    .map((line) => line.trim())
  const last = lines.pop()
  if (!last?.startsWith(daemon)) return
  const error = last.slice(daemon.length)
  const prefix = networking + name + ' ('
  const suffix = '): failed to bind host port 127.0.0.1:' + port + '/tcp: address already in use'
  if (!error.startsWith(prefix) || !error.endsWith(suffix)) return
  if (!fullId.test(error.slice(prefix.length, -suffix.length))) return
  const expected = [
    'Network ' + project + '_default Creating',
    'Network ' + project + '_default Created',
    'Container ' + name + ' Creating',
    'Container ' + name + ' Created',
    'Container ' + name + ' Starting',
    'Container ' + name + ' ' + last,
  ]
  return lines.length === expected.length && expected.every((line, i) => lines[i] === line)
    ? error
    : undefined
}

function resources(project: string) {
  const filter = 'label=com.docker.compose.project=' + project
  return {
    container: docker('ps', '--all', '--no-trunc', '--quiet', '--filter', filter),
    network: docker('network', 'ls', '--no-trunc', '--quiet', '--filter', filter),
    volume: docker('volume', 'ls', '--quiet', '--filter', filter),
  }
}

export function assertUnusedProject(project: string) {
  const { container, network, volume } = resources(project)
  if (container || network || volume) throw new Error('临时 PostgreSQL 项目已存在，拒绝复用')
}

const fields = [
  '{{.Id}}',
  '{{.Name}}',
  '{{index .Config.Labels "com.docker.compose.project"}}',
  '{{index .Config.Labels "com.docker.compose.service"}}',
  '{{.State.Status}}',
  '{{.State.StartedAt}}',
  '{{len .Mounts}}',
  '{{range index .HostConfig.PortBindings "5432/tcp"}}{{.HostIp}}:{{.HostPort}};{{end}}',
  '{{.State.Error}}',
].join('|')

export class BindConflict extends Error {
  readonly failure: string
  constructor(message: string, failure: string) {
    super(message)
    this.failure = failure
  }
}

export function failedPublication(project: string, port: number, failure: string) {
  let pinned: ReturnType<typeof resources> | undefined
  function guardCleanup() {
    const snapshot = resources(project)
    const { container, network, volume } = snapshot
    if (!fullId.test(container) || !fullId.test(network) || volume)
      throw new Error('无法确认绑定失败项目的独占资源')
    if (pinned && (pinned.container !== container || pinned.network !== network))
      throw new Error('绑定失败项目的资源已替换')
    const expected = [
      container,
      '/' + project + '-postgres-1',
      project,
      'postgres',
      'created',
      '0001-01-01T00:00:00Z',
      '0',
      '127.0.0.1:' + port + ';',
      failure,
    ]
    const actual = docker('inspect', '--type', 'container', '--format', fields, container)
    const name = docker('network', 'inspect', '--format', '{{.Name}}', network)
    if (actual !== expected.join('|') || name !== project + '_default')
      throw new Error('绑定失败实例与本次创建记录不符')
    pinned = snapshot
  }
  function verifyRemoved() {
    assertUnusedProject(project)
    if (
      !pinned ||
      docker('ps', '--all', '--quiet', '--filter', 'id=' + pinned.container) ||
      docker('network', 'ls', '--quiet', '--filter', 'id=' + pinned.network)
    )
      throw new Error('绑定失败实例未完整回收')
  }
  return { guardCleanup, verifyRemoved }
}
