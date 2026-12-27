import { randomBytes } from 'node:crypto'
import { open, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { RenderError, renderFail } from './errors.ts'
import { isSandboxOwnerScope } from './sandbox-config.ts'
import { ensureWorkerStateDir, readWorkerOwnerScope, workerStateDir } from './worker-state.ts'

const LEDGER_FILE = 'ledger.json'
const LOCK_FILE = 'ledger.lock'
const LEDGER_VERSION = 2
const LEGACY_LEDGER_VERSION = 1
const LOCK_TTL_MS = 5_000
const LOCK_WAIT_MS = 5_000
const LOCK_RETRY_MS = 15

export type WorkerResourceLimits = {
  maxConcurrency: number
  totalMemoryBytes: number
  totalTmpfsBytes: number
  totalTempDiskBytes: number
}

export type WorkerOwner = {
  pid: number
  hostname: string
  instance: string
}

export type WorkerReservationRequest = {
  owner: WorkerOwner
  requestId: string
  jobId: string
  containerName: string
  kind: 'command' | 'stream'
  memoryBytes: number
  tmpfsBytes: number
  tempDiskBytes: number
  leaseMs: number
}

type WorkerReservation = WorkerReservationRequest & {
  ownerScope: string
  startedAt: number
  heartbeatAt: number
  expiresAt: number
}

export type LedgerSweep = {
  activeContainerNames: Set<string>
  activeJobIds: Set<string>
  staleContainerNames: Set<string>
  staleJobIds: Set<string>
}

type LedgerFile = {
  version: number
  scope: string
  reservations: Record<string, WorkerReservation>
}

type RawRecord = Record<string, unknown>

function objectOf(value: unknown): RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as RawRecord) : {}
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException | undefined)?.code === 'EPERM'
  }
}

export function currentWorkerOwner(instance: string): WorkerOwner {
  return { pid: process.pid, hostname: hostname(), instance }
}

function isReservationStale(reservation: WorkerReservation, now: number): boolean {
  if (reservation.owner.hostname === hostname()) return !isProcessAlive(reservation.owner.pid)
  return reservation.expiresAt <= now
}

function workerLockPath(workRoot: string): string {
  return join(workerStateDir(workRoot), LOCK_FILE)
}

function ledgerPath(workRoot: string): string {
  return join(workerStateDir(workRoot), LEDGER_FILE)
}

function scopeFail(detail: string): never {
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程 owner scope 状态无效', detail)
}

function isPlainRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function corruptLedger(message: string, detail: string): never {
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', message, detail)
}

function isEmptyLegacyLedger(record: RawRecord): boolean {
  const reservations = record.reservations
  return (
    record.version === LEGACY_LEDGER_VERSION &&
    isPlainRecord(reservations) &&
    Object.keys(reservations).length === 0
  )
}

function parseReservation(value: unknown, expectedScope: string): WorkerReservation {
  const entry = objectOf(value)
  const owner = objectOf(entry.owner)
  const ownerScope = stringOf(entry.ownerScope)
  if (ownerScope !== expectedScope) {
    corruptLedger('渲染工作进程状态 scope 不匹配', 'WORKER_STATE_CORRUPT')
  }
  return {
    ownerScope,
    owner: {
      pid: numberOr(owner.pid, 0),
      hostname: stringOf(owner.hostname),
      instance: stringOf(owner.instance),
    },
    requestId: stringOf(entry.requestId),
    jobId: stringOf(entry.jobId),
    containerName: stringOf(entry.containerName),
    kind: entry.kind === 'stream' ? 'stream' : 'command',
    memoryBytes: numberOr(entry.memoryBytes, 0),
    tmpfsBytes: numberOr(entry.tmpfsBytes, 0),
    tempDiskBytes: numberOr(entry.tempDiskBytes, 0),
    leaseMs: numberOr(entry.leaseMs, 0),
    startedAt: numberOr(entry.startedAt, 0),
    heartbeatAt: numberOr(entry.heartbeatAt, 0),
    expiresAt: numberOr(entry.expiresAt, 0),
  }
}

function parseLedger(raw: string, expectedScope: string): LedgerFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    corruptLedger('渲染工作进程状态文件损坏', 'WORKER_STATE_CORRUPT')
  }
  const record = objectOf(parsed)
  if (isEmptyLegacyLedger(record)) {
    return { version: LEDGER_VERSION, scope: expectedScope, reservations: {} }
  }
  if (record.version !== LEDGER_VERSION || record.scope !== expectedScope) {
    corruptLedger('渲染工作进程状态版本不兼容', 'WORKER_STATE_CORRUPT')
  }
  if (!isPlainRecord(record.reservations)) {
    corruptLedger('渲染工作进程状态文件损坏', 'WORKER_STATE_CORRUPT')
  }
  const reservations: Record<string, WorkerReservation> = {}
  for (const [key, value] of Object.entries(record.reservations)) {
    reservations[key] = parseReservation(value, expectedScope)
  }
  return { version: LEDGER_VERSION, scope: expectedScope, reservations }
}

async function readLedger(workRoot: string, ownerScope: string): Promise<LedgerFile> {
  if (!isSandboxOwnerScope(ownerScope)) return scopeFail('WORKER_SCOPE_CORRUPT')
  const persisted = await readWorkerOwnerScope(workRoot)
  if (persisted !== ownerScope) return scopeFail('WORKER_SCOPE_CORRUPT')
  let raw: string
  try {
    raw = await readFile(ledgerPath(workRoot), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      return { version: LEDGER_VERSION, scope: ownerScope, reservations: {} }
    }
    return renderFail('RENDER_SANDBOX_UNAVAILABLE', '无法读取渲染工作进程状态', 'WORKER_STATE_IO')
  }
  return parseLedger(raw, ownerScope)
}

async function writeLedger(workRoot: string, ledger: LedgerFile): Promise<void> {
  if (!isSandboxOwnerScope(ledger.scope)) return scopeFail('WORKER_SCOPE_CORRUPT')
  const target = ledgerPath(workRoot)
  const temp = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    await writeFile(temp, `${JSON.stringify(ledger)}\n`, { encoding: 'utf8', mode: 0o600 })
    await rename(temp, target)
  } catch {
    await unlink(temp).catch(() => undefined)
    renderFail('RENDER_SANDBOX_UNAVAILABLE', '无法写入渲染工作进程状态', 'WORKER_STATE_IO')
  }
}

type LockRecord = {
  pid: number
  hostname: string
  expiresAt: number
}

function lockIsStale(lock: LockRecord, now: number): boolean {
  if (lock.hostname === hostname()) return !isProcessAlive(lock.pid)
  return lock.expiresAt <= now
}

function parseLock(raw: string): LockRecord | undefined {
  try {
    const record = objectOf(JSON.parse(raw) as unknown)
    const pid = numberOr(record.pid, 0)
    const host = stringOf(record.hostname)
    const expiresAt = numberOr(record.expiresAt, 0)
    if (pid <= 0 || host.length === 0 || expiresAt <= 0) return undefined
    return { pid, hostname: host, expiresAt }
  } catch {
    return undefined
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function acquireLock(workRoot: string): Promise<() => Promise<void>> {
  await ensureWorkerStateDir(workRoot)
  const lockPath = workerLockPath(workRoot)
  const deadline = Date.now() + LOCK_WAIT_MS
  for (;;) {
    try {
      const handle = await open(lockPath, 'wx', 0o600)
      try {
        await handle.writeFile(
          JSON.stringify({ pid: process.pid, hostname: hostname(), expiresAt: Date.now() + LOCK_TTL_MS }),
          'utf8',
        )
      } finally {
        await handle.close()
      }
      return async () => {
        await unlink(lockPath).catch(() => undefined)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'EEXIST') {
        return renderFail('RENDER_SANDBOX_UNAVAILABLE', '无法获取渲染工作进程状态锁', 'WORKER_STATE_IO')
      }
      let raw = ''
      try {
        raw = await readFile(lockPath, 'utf8')
      } catch {
        continue
      }
      const lock = parseLock(raw)
      if (lock === undefined || lockIsStale(lock, Date.now())) {
        await unlink(lockPath).catch(() => undefined)
        continue
      }
      if (Date.now() >= deadline) {
        return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程状态锁等待超时', 'WORKER_STATE_LOCK')
      }
      await delay(LOCK_RETRY_MS)
    }
  }
}

async function withLedgerLock<T>(workRoot: string, action: () => Promise<T>): Promise<T> {
  const release = await acquireLock(workRoot)
  try {
    return await action()
  } finally {
    await release()
  }
}

function pruneStale(
  ledger: LedgerFile,
  now: number,
): { changed: boolean; stale: { containerNames: string[]; jobIds: string[] } } {
  let changed = false
  const stale = { containerNames: [] as string[], jobIds: [] as string[] }
  for (const [key, reservation] of Object.entries(ledger.reservations)) {
    if (!isReservationStale(reservation, now)) continue
    delete ledger.reservations[key]
    changed = true
    if (reservation.containerName.length > 0) stale.containerNames.push(reservation.containerName)
    if (reservation.jobId.length > 0) stale.jobIds.push(reservation.jobId)
  }
  return { changed, stale }
}

function sweepFromLedger(ledger: LedgerFile, now: number): LedgerSweep {
  const { stale } = pruneStale(ledger, now)
  return {
    activeContainerNames: new Set(
      Object.values(ledger.reservations)
        .map((entry) => entry.containerName)
        .filter((name) => name.length > 0),
    ),
    activeJobIds: new Set(
      Object.values(ledger.reservations)
        .map((entry) => entry.jobId)
        .filter((jobId) => jobId.length > 0),
    ),
    staleContainerNames: new Set(stale.containerNames),
    staleJobIds: new Set(stale.jobIds),
  }
}

export async function sweepWorkerLedger(workRoot: string, ownerScope: string): Promise<LedgerSweep> {
  return withLedgerLock(workRoot, async () => {
    const ledger = await readLedger(workRoot, ownerScope)
    const sweep = sweepFromLedger(ledger, Date.now())
    if (sweep.staleContainerNames.size > 0 || sweep.staleJobIds.size > 0) {
      await writeLedger(workRoot, ledger)
    }
    return sweep
  })
}

function capacityDetail(
  ledger: LedgerFile,
  limits: WorkerResourceLimits,
  request: WorkerReservationRequest,
): string | undefined {
  const live = Object.values(ledger.reservations)
  if (live.length + 1 > limits.maxConcurrency) return 'CAPACITY:CONCURRENCY'
  const memory = live.reduce((total, entry) => total + entry.memoryBytes, 0)
  if (memory + request.memoryBytes > limits.totalMemoryBytes) return 'CAPACITY:MEMORY'
  const tmpfs = live.reduce((total, entry) => total + entry.tmpfsBytes, 0)
  if (tmpfs + request.tmpfsBytes > limits.totalTmpfsBytes) return 'CAPACITY:TMPFS'
  const disk = live.reduce((total, entry) => total + entry.tempDiskBytes, 0)
  if (disk + request.tempDiskBytes > limits.totalTempDiskBytes) return 'CAPACITY:TEMPDISK'
  return undefined
}

export type WorkerReservationOutcome =
  | { reserved: true; reservationId: string; sweep: LedgerSweep }
  | { reserved: false; error: RenderError; sweep: LedgerSweep }

export async function reserveWorkerSlot(
  workRoot: string,
  limits: WorkerResourceLimits,
  request: WorkerReservationRequest,
): Promise<WorkerReservationOutcome> {
  return withLedgerLock(workRoot, async () => {
    const ownerScope = await readWorkerOwnerScope(workRoot)
    const ledger = await readLedger(workRoot, ownerScope)
    const now = Date.now()
    const sweep = sweepFromLedger(ledger, now)
    const detail = capacityDetail(ledger, limits, request)
    if (detail !== undefined) {
      if (sweep.staleContainerNames.size > 0 || sweep.staleJobIds.size > 0) {
        await writeLedger(workRoot, ledger)
      }
      return {
        reserved: false,
        error: new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程容量不足', detail),
        sweep,
      }
    }
    const reservationId = `${request.owner.instance}:${request.requestId}`
    ledger.reservations[reservationId] = {
      ...request,
      ownerScope,
      startedAt: now,
      heartbeatAt: now,
      expiresAt: now + request.leaseMs,
    }
    await writeLedger(workRoot, ledger)
    return { reserved: true, reservationId, sweep }
  })
}

export async function releaseWorkerReservation(workRoot: string, reservationId: string): Promise<void> {
  await withLedgerLock(workRoot, async () => {
    const ownerScope = await readWorkerOwnerScope(workRoot)
    const ledger = await readLedger(workRoot, ownerScope)
    if (!(reservationId in ledger.reservations)) return
    delete ledger.reservations[reservationId]
    await writeLedger(workRoot, ledger)
  })
}

export async function touchWorkerReservations(
  workRoot: string,
  owner: WorkerOwner,
  leaseMs: number,
): Promise<void> {
  await withLedgerLock(workRoot, async () => {
    const ownerScope = await readWorkerOwnerScope(workRoot)
    const ledger = await readLedger(workRoot, ownerScope)
    const now = Date.now()
    let changed = false
    for (const [key, reservation] of Object.entries(ledger.reservations)) {
      if (
        reservation.owner.instance !== owner.instance ||
        reservation.owner.pid !== owner.pid ||
        key.length === 0
      ) {
        continue
      }
      reservation.heartbeatAt = now
      reservation.expiresAt = now + leaseMs
      changed = true
    }
    if (changed) await writeLedger(workRoot, ledger)
  })
}
