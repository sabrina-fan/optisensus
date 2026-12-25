import { verifyConcurrentScenario } from './jm-016-recycle-concurrent-scenario.mts'
import { verifyCoreScenario } from './jm-016-recycle-core-scenario.mts'
import { verifyFailureRestoreScenario } from './jm-016-recycle-failure-scenario.mts'
import { verifyPurgeScenario } from './jm-016-recycle-purge-scenario.mts'
import type { RecycleBase } from './jm-016-recycle-scenario-support.mts'

export type { RecycleBase } from './jm-016-recycle-scenario-support.mts'

export async function runRecycleCoreScenario(base: RecycleBase): Promise<void> {
  await verifyCoreScenario(base)
}

export async function runRecycleFailureRestoreScenario(base: RecycleBase): Promise<void> {
  await verifyFailureRestoreScenario(base)
}

export async function runRecyclePurgeScenario(base: RecycleBase): Promise<void> {
  await verifyPurgeScenario(base)
}

export async function runRecycleConcurrentScenario(base: RecycleBase): Promise<void> {
  await verifyConcurrentScenario(base)
}
