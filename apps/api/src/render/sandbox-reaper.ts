import { SANDBOX_CONTAINER_LABEL, type SandboxRuntimeConfig } from './sandbox-config.ts'
import { runDockerQuiet, type DockerQuietResult } from './sandbox-cli.ts'

export type { DockerQuietResult } from './sandbox-cli.ts'

export type DockerRunner = (args: readonly string[]) => Promise<DockerQuietResult>

export type OrphanReapOptions = {
  now?: number
  graceMs?: number
  timeoutMs?: number
  runDocker?: DockerRunner
}

export type OrphanReapReport = {
  ok: boolean
  scanned: number
  removed: string[]
  skipped: number
  errors: string[]
}

type ActiveContainer = {
  jobId: string | undefined
  refs: number
}

const SANDBOX_LABEL_KEY = 'optisensus.render.sandbox'
const JOB_LABEL_KEY = 'optisensus.render.job'
const DEFAULT_REAP_TIMEOUT_MS = 5_000
const CONTAINER_ID_PATTERN = /^[0-9a-f]{12,64}$/u
const ACTIVE_CONTAINERS = new Map<string, ActiveContainer>()
const IN_FLIGHT = new Set<string>()

const SANDBOX_ORPHAN_GRACE_MS = 10 * 60_000

export function registerActiveSandboxContainer(containerName: string, jobId?: string): void {
  const existing = ACTIVE_CONTAINERS.get(containerName)
  if (existing !== undefined) {
    existing.refs += 1
    existing.jobId = jobId ?? existing.jobId
    return
  }
  ACTIVE_CONTAINERS.set(containerName, { jobId, refs: 1 })
}

export function releaseActiveSandboxContainer(containerName: string): void {
  const existing = ACTIVE_CONTAINERS.get(containerName)
  if (existing === undefined) return
  existing.refs -= 1
  if (existing.refs <= 0) ACTIVE_CONTAINERS.delete(containerName)
}

function isActiveContainer(containerName: string, containerId: string, jobId: string): boolean {
  if (ACTIVE_CONTAINERS.has(containerName) || ACTIVE_CONTAINERS.has(containerId)) return true
  for (const active of ACTIVE_CONTAINERS.values()) {
    if (active.jobId !== undefined && active.jobId === jobId) return true
  }
  return false
}

function reportError(report: OrphanReapReport, message: string): void {
  report.errors.push(message)
}

function parseContainerIds(stdout: string): string[] {
  const ids: string[] = []
  for (const line of stdout.split(/\r?\n/u)) {
    const id = line.trim()
    if (CONTAINER_ID_PATTERN.test(id)) ids.push(id)
  }
  return ids
}

type InspectedContainer = {
  id: string
  name: string
  status: string
  createdMs: number
  labels: Record<string, unknown>
}

function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function parseInspect(stdout: string): InspectedContainer | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed)) return undefined
  const record = objectOf(parsed[0])
  const config = objectOf(record.Config)
  const rawCreated = stringOf(record.Created)
  return {
    id: stringOf(record.Id),
    name: stringOf(record.Name).replace(/^\/+/u, ''),
    status: stringOf(objectOf(record.State).Status).toLowerCase(),
    createdMs: rawCreated.length > 0 ? Date.parse(rawCreated) : Number.NaN,
    labels: objectOf(config.Labels),
  }
}

function shouldRemove(
  container: InspectedContainer,
  now: number,
  graceMs: number,
): { remove: boolean; reason?: string } {
  const sandboxLabel = container.labels[SANDBOX_LABEL_KEY]
  if (sandboxLabel !== '1') return { remove: false, reason: 'unlabeled' }
  const jobLabel = container.labels[JOB_LABEL_KEY]
  if (typeof jobLabel !== 'string' || jobLabel.length === 0) return { remove: false, reason: 'no job label' }
  if (isActiveContainer(container.name, container.id, jobLabel)) {
    return { remove: false, reason: 'active' }
  }
  if (container.status === 'exited' || container.status === 'dead') return { remove: true }
  if (!Number.isFinite(container.createdMs)) return { remove: false, reason: 'unknown age' }
  if (now - container.createdMs < graceMs) return { remove: false, reason: 'within grace' }
  return { remove: true }
}

function defaultRunner(config: SandboxRuntimeConfig, timeoutMs: number): DockerRunner {
  return (args) => runDockerQuiet(config, args, timeoutMs)
}

async function removeContainer(report: OrphanReapReport, id: string, runDocker: DockerRunner): Promise<void> {
  try {
    const result = await runDocker(['rm', '-f', id])
    if (result.code === 0) {
      report.removed.push(id)
      return
    }
    reportError(report, `rm ${id} failed (code ${result.code ?? 'timeout'})`)
  } catch (error) {
    reportError(report, `rm ${id} failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function inspectAndMaybeRemove(
  report: OrphanReapReport,
  id: string,
  runDocker: DockerRunner,
  now: number,
  graceMs: number,
): Promise<void> {
  let inspected: InspectedContainer | undefined
  try {
    const result = await runDocker(['inspect', id])
    if (result.code !== 0) {
      reportError(report, `inspect ${id} failed (code ${result.code ?? 'timeout'})`)
      return
    }
    inspected = parseInspect(result.stdout)
  } catch (error) {
    reportError(report, `inspect ${id} failed: ${error instanceof Error ? error.message : String(error)}`)
    return
  }
  if (inspected === undefined) {
    reportError(report, `inspect ${id} returned invalid JSON`)
    return
  }
  if (inspected.id.length > 0 && inspected.id !== id) inspected.id = id
  const decision = shouldRemove({ ...inspected, id }, now, graceMs)
  if (!decision.remove) {
    report.skipped += 1
    return
  }
  await removeContainer(report, id, runDocker)
}

async function listContainerIds(
  runDocker: DockerRunner,
  report: OrphanReapReport,
): Promise<string[] | undefined> {
  let list: DockerQuietResult
  try {
    list = await runDocker(['ps', '-aq', '--filter', `label=${SANDBOX_CONTAINER_LABEL}`])
  } catch (error) {
    reportError(report, `ps failed: ${error instanceof Error ? error.message : String(error)}`)
    return undefined
  }
  if (list.code !== 0) {
    reportError(report, `ps failed (code ${list.code ?? 'timeout'})`)
    return undefined
  }
  return parseContainerIds(list.stdout)
}

export async function reapOrphanSandboxContainers(
  config: SandboxRuntimeConfig,
  options: OrphanReapOptions = {},
): Promise<OrphanReapReport> {
  const report: OrphanReapReport = { ok: true, scanned: 0, removed: [], skipped: 0, errors: [] }
  if (config.driver !== 'docker') return report
  const timeoutMs = options.timeoutMs ?? DEFAULT_REAP_TIMEOUT_MS
  const runDocker = options.runDocker ?? defaultRunner(config, timeoutMs)
  const now = options.now ?? Date.now()
  const graceMs = options.graceMs ?? SANDBOX_ORPHAN_GRACE_MS
  const ids = await listContainerIds(runDocker, report)
  if (ids === undefined) {
    report.ok = false
    return report
  }
  report.scanned = ids.length
  for (const id of ids) {
    await inspectAndMaybeRemove(report, id, runDocker, now, graceMs)
  }
  return report
}

export function scheduleSandboxOrphanReap(
  config: SandboxRuntimeConfig,
  options: OrphanReapOptions = {},
): undefined {
  if (config.driver !== 'docker') return undefined
  const key = `${config.dockerContext ?? ''}\u0000${config.dockerBin}`
  if (IN_FLIGHT.has(key)) return undefined
  IN_FLIGHT.add(key)
  const immediate = setImmediate(() => {
    void reapOrphanSandboxContainers(config, options)
      .catch(() => undefined)
      .finally(() => {
        IN_FLIGHT.delete(key)
      })
  })
  immediate.unref()
  return undefined
}
