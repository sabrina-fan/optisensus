import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import {
  createSimulatorState,
  publishProfile,
  rollbackProfile,
  seedCredential,
  seedProfile,
  setAuthorization,
  setCredentialStatus,
  setProfileEnabled,
} from './mp-005-simulator-state.mts'
import { handleSimulatorRequest } from './mp-005-simulator-routes.mts'
import type { SimUsageOverride } from './mp-005-simulator-types.mts'
import type { SimAnalysisScenario } from './mp-006-simulator-types.mts'
import type { SimulatorControls, SimulatorOptions } from './mp-005-simulator-types.mts'

export type Mp005Simulator = SimulatorControls

function listen(server: Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      assert.ok(address && typeof address === 'object')
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise((resolveClose) => server.close(() => resolveClose()))
}

function failureControls(
  state: ReturnType<typeof createSimulatorState>,
): Pick<
  Mp005Simulator,
  | 'failNext'
  | 'failNextSubmit'
  | 'failNextLookup'
  | 'failNextSpeech'
  | 'overrideNext'
  | 'setNextUsageOverride'
  | 'setUsageOverride'
  | 'failNextUsageDetail'
  | 'holdNextModelDetail'
> {
  return {
    failNext(status, code) {
      state.failures.push({ status, code })
    },
    failNextLookup(status, code) {
      state.lookupFailures.push({ status, code })
    },
    failNextSubmit(status, code) {
      state.submitFailures.push({ status, code })
    },
    failNextSpeech(status, code) {
      state.speechFailures.push({ status, code })
    },
    setNextUsageOverride(value: SimUsageOverride | undefined) {
      state.nextUsageOverride = value
    },
    setUsageOverride(usageId: string, value: SimUsageOverride | undefined) {
      if (value === undefined) state.usageOverrides.delete(usageId)
      else state.usageOverrides.set(usageId, value)
    },
    failNextUsageDetail(status, code) {
      state.usageDetailFailures.push({ status, code })
    },
    holdNextModelDetail(ownerNamespace) {
      assert.equal(state.heldModelDetail, undefined)
      const hold = {
        ownerNamespace,
        release() {
          if (state.heldModelDetail === hold) delete state.heldModelDetail
        },
      }
      state.heldModelDetail = hold
      return hold
    },
    overrideNext(status, body) {
      state.override = { status, body }
    },
  }
}

function speechControls(
  state: ReturnType<typeof createSimulatorState>,
): Pick<
  Mp005Simulator,
  | 'setSpeechExtra'
  | 'setSpeechScenario'
  | 'setAnalysisOutcome'
  | 'setAnalysisDelayMs'
  | 'setSynthesisAudio'
  | 'setAnalysisScenario'
> {
  return {
    setSpeechExtra(value) {
      state.speech.extra = value
    },
    setSpeechScenario(value) {
      state.speech.scenario = value
    },
    setAnalysisOutcome(value) {
      state.speech.analysisOutcome = value
    },
    setAnalysisDelayMs(value) {
      state.speech.analysisDelayMs = Number.isFinite(value) && value > 0 ? value : 0
    },
    setSynthesisAudio(value) {
      state.speech.synthesisAudio = value
    },
    setAnalysisScenario(value: SimAnalysisScenario | undefined) {
      state.speech.analysisScenario = value
    },
  }
}

function simulatorControls(
  state: ReturnType<typeof createSimulatorState>,
  url: string,
  server: Server,
): Mp005Simulator {
  return {
    url,
    requests: state.requests,
    operations: state.operations,
    seedProfile: (ownerNamespace, input) => seedProfile(state, ownerNamespace, input),
    publish: (ownerNamespace, profileKey, change) =>
      publishProfile(state, ownerNamespace, profileKey, change),
    rollback: (ownerNamespace, profileKey, targetVersion) =>
      rollbackProfile(state, ownerNamespace, profileKey, targetVersion),
    setModelCost(cost) {
      state.prices.set(cost.profileKey, cost)
    },
    setProfileEnabled: (ownerNamespace, profileKey, enabled) =>
      setProfileEnabled(state, ownerNamespace, profileKey, enabled),
    setAuthorization: (ownerNamespace, profileKey, authorizationState, expiresAt) =>
      setAuthorization(state, ownerNamespace, profileKey, authorizationState, expiresAt),
    setCredentialStatus: (ownerNamespace, alias, status) =>
      setCredentialStatus(state, ownerNamespace, alias, status),
    seedCredential: (ownerNamespace, input) => seedCredential(state, ownerNamespace, input),
    ...failureControls(state),
    loseNextSpeechResponseAfterCommit() {
      state.dropSpeechResponseAfterCommit = true
    },
    setCapabilityExtra(value) {
      state.capabilityExtra = value
    },
    setAdminExtra(value) {
      state.adminExtra = value
    },
    ...speechControls(state),
    loseNextResponseAfterCommit() {
      state.dropResponseAfterCommit = true
    },
    omitNextInvocationUsageId() {
      state.omitNextSubmitUsageId = true
    },
    invocation: (ownerNamespace, invocationId) => {
      const invocation = state.invocations.get(invocationId)
      return invocation?.ownerNamespace === ownerNamespace ? invocation : undefined
    },
    close: () => closeServer(server),
  }
}

export async function startMp005Simulator(options: SimulatorOptions): Promise<Mp005Simulator> {
  const state = createSimulatorState(options)
  const server = createServer((request, response) => {
    void handleSimulatorRequest(state, request, response)
  })
  return simulatorControls(state, await listen(server), server)
}
