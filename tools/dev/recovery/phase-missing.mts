import type { DrillState } from './state.mts'
import { runCleanupHoldsScenario } from './phase-cleanup-holds.mts'
import { runMissingSourceScenario } from './phase-missing-source.mts'
import { runUnconfirmedOutputScenario } from './phase-unconfirmed.mts'

export async function phaseMissingObjectsAndCleanup(state: DrillState): Promise<void> {
  const missingSource = await runMissingSourceScenario(state)
  const unconfirmedOutput = await runUnconfirmedOutputScenario(state)
  const cleanupHolds = await runCleanupHoldsScenario(state)
  state.phases.missingObjects = { status: 'ok', missingSource, unconfirmedOutput }
  state.phases.cleanupHolds = cleanupHolds
}
