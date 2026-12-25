import {
  assertConflictRestoreAndRestore,
  assertDeleteValidation,
  assertRestoreNoopAndCycle,
  createCoreFixture,
  deleteAndAssertTrash,
} from './jm-016-recycle-core-a.mts'
import {
  assertCrossProjectIsolation,
  assertCrossWorkspaceIsolation,
  assertViewerAndAnonymous,
} from './jm-016-recycle-core-access.mts'
import { assertBusyDeleteRejected } from './jm-016-recycle-core-b.mts'
import type { RecycleBase } from './jm-016-recycle-scenario-support.mts'

export async function verifyCoreScenario(base: RecycleBase): Promise<void> {
  const fixture = await createCoreFixture(base)
  await assertDeleteValidation(base, fixture)
  const deleted = await deleteAndAssertTrash(base, fixture)
  await assertConflictRestoreAndRestore(base, fixture, deleted)
  await assertRestoreNoopAndCycle(base, fixture)
  await assertBusyDeleteRejected(base, fixture)
  await assertViewerAndAnonymous(base, fixture)
  await assertCrossProjectIsolation(base, fixture)
  await assertCrossWorkspaceIsolation(base, fixture)
}
