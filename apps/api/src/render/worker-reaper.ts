import { reapOrphanSandboxContainers, type OrphanReapReport } from './sandbox-reaper.ts'
import { sweepWorkerLedger, type LedgerSweep } from './worker-ledger.ts'
import type { RenderWorkerConfig } from './worker-config.ts'

const REAP_TIMEOUT_MS = 5000

function mergeSweeps(...sweeps: (LedgerSweep | undefined)[]): LedgerSweep {
  const merged: LedgerSweep = {
    activeContainerNames: new Set(),
    activeJobIds: new Set(),
    staleContainerNames: new Set(),
    staleJobIds: new Set(),
  }
  for (const sweep of sweeps) {
    if (sweep === undefined) continue
    for (const name of sweep.activeContainerNames) merged.activeContainerNames.add(name)
    for (const jobId of sweep.activeJobIds) merged.activeJobIds.add(jobId)
    for (const name of sweep.staleContainerNames) merged.staleContainerNames.add(name)
    for (const jobId of sweep.staleJobIds) merged.staleJobIds.add(jobId)
  }
  return merged
}

export type WorkerReaper = {
  run(extra?: LedgerSweep): Promise<OrphanReapReport>
  runSafe(extra?: LedgerSweep): void
  reapNow(): Promise<OrphanReapReport>
  reapStale(sweep: LedgerSweep, active: { containerName: string; jobId: string }): void
}

function failedReport(): OrphanReapReport {
  return { ok: false, scanned: 0, removed: [], skipped: 0, errors: ['reap'] }
}

function reapWith(
  config: RenderWorkerConfig,
  sweep: LedgerSweep,
  ownerScope: string,
): Promise<OrphanReapReport> {
  return reapOrphanSandboxContainers(config.sandbox, {
    ownerScope,
    timeoutMs: REAP_TIMEOUT_MS,
    activeContainerNames: sweep.activeContainerNames,
    activeJobIds: sweep.activeJobIds,
    staleContainerNames: sweep.staleContainerNames,
    staleJobIds: sweep.staleJobIds,
  })
}

export function createWorkerReaper(
  config: RenderWorkerConfig,
  closing: () => boolean,
  ownerScope: string,
): WorkerReaper {
  let reaping: Promise<OrphanReapReport> | undefined
  let pendingReap: LedgerSweep | undefined

  async function run(extra?: LedgerSweep): Promise<OrphanReapReport> {
    if (closing()) return { ok: true, scanned: 0, removed: [], skipped: 0, errors: [] }
    const sweep = mergeSweeps(await sweepWorkerLedger(config.workRoot, ownerScope), extra)
    return reapWith(config, sweep, ownerScope)
  }

  function runSafe(extra?: LedgerSweep): void {
    if (closing()) return
    if (reaping !== undefined) {
      if (extra !== undefined) pendingReap = mergeSweeps(pendingReap, extra)
      return
    }
    reaping = run(extra)
      .catch(failedReport)
      .finally(() => {
        reaping = undefined
        const pending = pendingReap
        pendingReap = undefined
        if (pending !== undefined && !closing()) runSafe(pending)
      })
  }

  async function reapNow(): Promise<OrphanReapReport> {
    return reapWith(config, await sweepWorkerLedger(config.workRoot, ownerScope), ownerScope)
  }

  function reapStale(sweep: LedgerSweep, active: { containerName: string; jobId: string }): void {
    if (sweep.staleContainerNames.size === 0 && sweep.staleJobIds.size === 0) return
    const merged: LedgerSweep = {
      activeContainerNames: new Set([...sweep.activeContainerNames, active.containerName]),
      activeJobIds: new Set([...sweep.activeJobIds, active.jobId]),
      staleContainerNames: sweep.staleContainerNames,
      staleJobIds: sweep.staleJobIds,
    }
    runSafe(merged)
  }

  return { run, runSafe, reapNow, reapStale }
}
