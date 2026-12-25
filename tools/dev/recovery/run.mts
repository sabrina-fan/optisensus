import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { JsonRecord } from '../integration/safety.mts'
import { IntegrationError } from '../integration/safety.mts'
import { parseArgs } from './cli.mts'
import { performCleanup } from './cleanup.mts'
import { prepareRecoveryEnvironment } from './context.mts'
import { updateFailureFromChecks, writeDrillEvidence } from './evidence.mts'
import { platformBaseUrlOf } from './provider.mts'
import { buildInitialState, fixtureScopeOf } from './state-factory.mts'
import { addTimeline, type DrillOptions, type DrillState } from './state.mts'
import { startTopologyServices } from './context.mts'
import { setupCoreState } from './setup.mts'
import { phaseInflightOutageAndRecovery } from './phase-outage.mts'
import { phaseServiceAndContainerRestart } from './phase-restart.mts'
import { phaseCredentialRotation } from './phase-rotation.mts'
import { phaseTempDiskLoss } from './phase-temp-disk.mts'
import { phaseTopologyRebuild } from './phase-topology.mts'
import { phaseMissingObjectsAndCleanup } from './phase-missing.mts'
import { phaseDuplicateDispatch } from './phase-duplicate.mts'
import { phaseLeaseAndLateAttempt } from './phase-lease.mts'
import { phaseCancelAndCleanup } from './phase-cancel.mts'
import { phaseAuthExpiryAndRenewal } from './phase-auth.mts'
import { phaseTimeoutAndReap } from './phase-timeout.mts'
import { phaseAuditSummary } from './phase-audit.mts'

const HERE = dirname(fileURLToPath(import.meta.url))

async function runFullPhases(state: DrillState): Promise<void> {
  addTimeline(state, 'full', 'full_stage_started', {})
  await phaseServiceAndContainerRestart(state)
  await phaseCredentialRotation(state)
  await phaseTempDiskLoss(state)
  await phaseTopologyRebuild(state)
  await phaseMissingObjectsAndCleanup(state)
  await phaseDuplicateDispatch(state)
  await phaseLeaseAndLateAttempt(state)
  await phaseCancelAndCleanup(state)
  await phaseAuthExpiryAndRenewal(state)
  await phaseTimeoutAndReap(state)
  await phaseAuditSummary(state)
  addTimeline(state, 'full', 'full_stage_completed', { checks: state.checks.length })
}

async function runPhases(state: DrillState, options: DrillOptions): Promise<void> {
  await startTopologyServices(state.env)
  addTimeline(state, 'prepare', 'services_started', {
    topology: state.env.topologyLabel,
    ports: { ...state.env.servicePorts },
    platform: platformBaseUrlOf(state.env),
  })
  await setupCoreState(state)
  await phaseInflightOutageAndRecovery(state)
  state.phases.core = {
    status: 'ok',
    scope: {
      identityKey: state.scope.identityKey,
      workbench: state.scope.workbench,
      ownerNamespace: state.scope.ownerNamespace,
      projectId: state.biz.projectId,
    },
    ids: { ...state.ids },
    requestPoint: state.requestPoint,
    mapping: state.mapping,
    probe: state.probe,
    display: state.display,
  }
  if (options.stage === 'full') await runFullPhases(state)
}

function failureOf(error: unknown): JsonRecord {
  return {
    code: error instanceof IntegrationError ? error.code : 'UNKNOWN_ERROR',
    message: error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500),
  }
}

async function runDrillMain(): Promise<void> {
  const options = parseArgs(process.argv.slice(2), resolve(HERE, '../../..'))
  const env = await prepareRecoveryEnvironment({
    repoRoot: resolve(HERE, '../../..'),
    runtimeRoot: options.runtimeRoot,
    runId: options.runId,
    evidenceDir: options.evidenceDir,
    target: 'local-synthetic',
  })
  const state = buildInitialState(options, env, fixtureScopeOf(env))
  let cleaned: JsonRecord | undefined
  try {
    await runPhases(state, options)
  } catch (error) {
    state.failure = failureOf(error)
  } finally {
    cleaned = await performCleanup(state)
  }
  updateFailureFromChecks(state)
  await writeDrillEvidence(state, env, cleaned)
}

await runDrillMain()
