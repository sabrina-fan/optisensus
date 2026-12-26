import { SANDBOX_CONTAINER_LABEL, type SandboxRuntimeConfig } from './sandbox-config.ts'
import { runDockerQuiet, type DockerQuietResult } from './sandbox-cli.ts'

export type { DockerQuietResult } from './sandbox-cli.ts'

export type DockerRunner = (args: readonly string[]) => Promise<DockerQuietResult>

export type OrphanReapOptions = {
  now?: number
  graceMs?: number
  timeoutMs?: number
  runDocker?: DockerRunner
  activeContainerNames?: ReadonlySet<string>
  activeJobIds?: ReadonlySet<string>
  staleContainerNames?: ReadonlySet<string>
  staleJobIds?: ReadonlySet<string>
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

type ReapSets = {
  activeContainerNames?: ReadonlySet<string>
  activeJobIds?: ReadonlySet<string>
  staleContainerNames?: ReadonlySet<string>
  staleJobIds?: ReadonlySet<string>
}

function inActiveSets(containerName: string, containerId: string, jobId: string, sets: ReapSets): boolean {
  return (
    sets.activeContainerNames?.has(containerName) === true ||
    sets.activeContainerNames?.has(containerId) === true ||
    sets.activeJobIds?.has(jobId) === true
  )
}

function hasLocalActiveJob(jobId: string): boolean {
  for (const active of ACTIVE_CONTAINERS.values()) {
    if (active.jobId !== undefined && active.jobId === jobId) return true
  }
  return false
}

function isActiveContainer(
  containerName: string,
  containerId: string,
  jobId: string,
  sets: ReapSets = {},
): boolean {
  if (ACTIVE_CONTAINERS.has(containerName) || ACTIVE_CONTAINERS.has(containerId)) return true
  return inActiveSets(containerName, containerId, jobId, sets) || hasLocalActiveJob(jobId)
}

function isStaleContainer(
  containerName: string,
  containerId: string,
  jobId: string,
  sets: ReapSets,
): boolean {
  return (
    sets.staleContainerNames?.has(containerName) === true ||
    sets.staleContainerNames?.has(containerId) === true ||
    sets.staleJobIds?.has(jobId) === true
  )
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

function sandboxJobLabel(container: InspectedContainer): { jobLabel?: string; skip?: string } {
  if (container.labels[SANDBOX_LABEL_KEY] !== '1') return { skip: 'unlabeled' }
  const jobLabel = container.labels[JOB_LABEL_KEY]
  if (typeof jobLabel !== 'string' || jobLabel.length === 0) return { skip: 'no job label' }
  return { jobLabel }
}

function shouldRemove(
  container: InspectedContainer,
  now: number,
  graceMs: number,
  sets: ReapSets = {},
): { remove: boolean; reason?: string } {
  const { jobLabel, skip } = sandboxJobLabel(container)
  if (jobLabel === undefined) return { remove: false, ...(skip === undefined ? {} : { reason: skip }) }
  if (isActiveContainer(container.name, container.id, jobLabel, sets)) {
    return { remove: false, reason: 'active' }
  }
  if (isStaleContainer(container.name, container.id, jobLabel, sets)) return { remove: true, reason: 'stale' }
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

type InspectContext = {
  report: OrphanReapReport
  id: string
  runDocker: DockerRunner
  now: number
  graceMs: number
  sets: ReapSets
}

async function inspectAndMaybeRemove(context: InspectContext): Promise<void> {
  const { report, id, runDocker, now, graceMs, sets } = context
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
  const decision = shouldRemove({ ...inspected, id }, now, graceMs, sets)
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

function reapSetsOf(options: OrphanReapOptions): ReapSets {
  return {
    ...(options.activeContainerNames === undefined
      ? {}
      : { activeContainerNames: options.activeContainerNames }),
    ...(options.activeJobIds === undefined ? {} : { activeJobIds: options.activeJobIds }),
    ...(options.staleContainerNames === undefined
      ? {}
      : { staleContainerNames: options.staleContainerNames }),
    ...(options.staleJobIds === undefined ? {} : { staleJobIds: options.staleJobIds }),
  }
}

async function reapContainers(ids: readonly string[], base: Omit<InspectContext, 'id'>): Promise<void> {
  for (const id of ids) await inspectAndMaybeRemove({ ...base, id })
}

export async function reapOrphanSandboxContainers(
  config: SandboxRuntimeConfig,
  options: OrphanReapOptions = {},
): Promise<OrphanReapReport> {
  const report: OrphanReapReport = { ok: true, scanned: 0, removed: [], skipped: 0, errors: [] }
  if (config.driver !== 'docker') return report
  const timeoutMs = options.timeoutMs ?? DEFAULT_REAP_TIMEOUT_MS
  const runDocker = options.runDocker ?? defaultRunner(config, timeoutMs)
  const ids = await listContainerIds(runDocker, report)
  if (ids === undefined) {
    report.ok = false
    return report
  }
  report.scanned = ids.length
  const sets = reapSetsOf(options)
  await reapContainers(ids, {
    report,
    runDocker,
    now: options.now ?? Date.now(),
    graceMs: options.graceMs ?? SANDBOX_ORPHAN_GRACE_MS,
    sets,
  })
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
