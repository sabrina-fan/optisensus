import { cleanupBatch, inspectBatch } from './cleanup-ops.mts'
import { stopComposeProject } from './compose.mts'
import { cleanedInspectIssues, cleanupIssues, inspectSummary, intactInspectIssues } from './run-check.mts'
import { errorRecord, otherLetter, type BatchLetter, type RunState } from './run-types.mts'
import { stopStartedServices } from './services.mts'
import type { JsonRecord } from './safety.mts'

type InspectMode = 'cleaned' | 'intact'

async function attemptCleanup(
  state: RunState,
  letter: BatchLetter,
  phase: string,
  second: boolean,
  issues: JsonRecord[],
): Promise<JsonRecord | undefined> {
  const context = state.contexts[letter]
  const evidencePath = state.preCleanupEvidence[letter]
  if (context === undefined || evidencePath === undefined) {
    issues.push({
      resource: `${letter}.${second ? 'second' : 'first'}`,
      message: '缺少批次上下文或清理前证据',
    })
    return undefined
  }
  try {
    const result = await cleanupBatch({
      runId: context.runId,
      workspace: context.workspace,
      runtimeRoot: state.runtimeRoot,
      evidencePath,
      target: state.target,
    })
    issues.push(...cleanupIssues(`${letter}.${second ? 'second' : 'first'}`, result, second))
    return result
  } catch (error) {
    issues.push(errorRecord(phase, `${letter}.${second ? 'second' : 'first'}`, error, state.secretList))
    return undefined
  }
}

type InspectCheckInput = {
  state: RunState
  letter: BatchLetter
  phase: string
  label: string
  mode: InspectMode
  issues: JsonRecord[]
}

async function inspectAndCheck(input: InspectCheckInput): Promise<JsonRecord | null> {
  const { state, letter, phase, label, mode, issues } = input
  const context = state.contexts[letter]
  if (context === undefined) {
    issues.push({ resource: `${label}.inspect`, message: '批次未准备，无法核对状态' })
    return null
  }
  try {
    const inspect = await inspectBatch({
      runId: context.runId,
      workspace: context.workspace,
      runtimeRoot: state.runtimeRoot,
    })
    const summary = inspectSummary(inspect)
    const found =
      mode === 'cleaned' ? cleanedInspectIssues(label, summary) : intactInspectIssues(label, summary)
    issues.push(...found)
    return { summary, controls: inspect.controls }
  } catch (error) {
    issues.push(errorRecord(phase, `${label}.inspect`, error, state.secretList))
    return null
  }
}

function otherMode(letter: BatchLetter): InspectMode {
  return letter === 'a' ? 'intact' : 'cleaned'
}

async function cleanupOneLetter(state: RunState, letter: BatchLetter): Promise<JsonRecord> {
  const other = otherLetter(letter)
  const issues: JsonRecord[] = []
  const first = await attemptCleanup(state, letter, 'cleanup-first', false, issues)
  const ownAfterFirst = await inspectAndCheck({
    state,
    letter,
    phase: 'cleanup-after-first',
    label: `${letter}.afterFirst`,
    mode: 'cleaned',
    issues,
  })
  const otherAfterFirst = await inspectAndCheck({
    state,
    letter: other,
    phase: 'cleanup-after-first',
    label: `${other}.after${letter}First`,
    mode: otherMode(letter),
    issues,
  })
  const second = await attemptCleanup(state, letter, 'cleanup-second', true, issues)
  const ownAfterSecond = await inspectAndCheck({
    state,
    letter,
    phase: 'cleanup-after-second',
    label: `${letter}.afterSecond`,
    mode: 'cleaned',
    issues,
  })
  const otherAfterSecond = await inspectAndCheck({
    state,
    letter: other,
    phase: 'cleanup-after-second',
    label: `${other}.after${letter}Second`,
    mode: otherMode(letter),
    issues,
  })
  for (const item of issues) state.failures.push({ phase: 'cleanup', ...item })
  const context = state.contexts[letter]
  return {
    runId: context?.runId ?? state.batch[letter].runId,
    evidenceFile: `base-008-integration-${letter}-pre-cleanup.json`,
    first: first ?? null,
    second: second ?? null,
    afterFirst: { own: ownAfterFirst, other: otherAfterFirst },
    afterSecond: { own: ownAfterSecond, other: otherAfterSecond },
    issues,
  }
}

function presentLetter(state: RunState, letter: BatchLetter): boolean {
  return state.prepared[letter] === true && state.contexts[letter] !== undefined
}

export async function cleanupAndVerify(state: RunState): Promise<void> {
  const cleanup: JsonRecord = {}
  for (const letter of ['a', 'b'] as const) {
    if (!presentLetter(state, letter)) {
      cleanup[letter] = { skipped: true, reason: '该批未完成准备，容器由 teardown 清理' }
      continue
    }
    cleanup[letter] = await cleanupOneLetter(state, letter)
  }
  state.evidence.cleanup = cleanup
  const finalChecks: JsonRecord = {}
  const issues: JsonRecord[] = []
  for (const letter of ['a', 'b'] as const) {
    if (!presentLetter(state, letter)) {
      finalChecks[letter] = null
      continue
    }
    finalChecks[letter] = await inspectAndCheck({
      state,
      letter,
      phase: 'final-checks',
      label: `${letter}.final`,
      mode: 'cleaned',
      issues,
    })
  }
  state.evidence.finalChecks = finalChecks
  for (const item of issues) state.failures.push({ phase: 'final-checks', ...item })
}

async function stopBatchServices(state: RunState, letter: BatchLetter): Promise<JsonRecord> {
  const started = state.services[letter]
  if (started === undefined) return { services: [], compose: 'not_started' }
  const stopped = await stopStartedServices(started.services, started.closeProxy)
  for (const result of stopped.services) {
    if (!result.stopped)
      state.failures.push({ phase: 'teardown', resource: letter + '.' + result.name, message: '服务未停止' })
  }
  if ('proxyError' in stopped)
    state.failures.push(errorRecord('teardown', letter + '.proxy', stopped.proxyError, state.secretList))
  return { services: stopped.services }
}

async function downCompose(state: RunState, letter: BatchLetter): Promise<JsonRecord> {
  const context = state.contexts[letter]
  const env =
    context === undefined
      ? undefined
      : { postgresPassword: context.secrets.postgresPassword, redisPassword: context.secrets.redisPassword }
  try {
    await stopComposeProject(state.batch[letter].runId, env)
    return { compose: 'down' }
  } catch (error) {
    state.failures.push(errorRecord('teardown', `${letter}.compose`, error, state.secretList))
    return { compose: 'failed' }
  }
}

export async function teardown(state: RunState): Promise<void> {
  const teardown: JsonRecord = {}
  for (const letter of ['a', 'b'] as const) {
    const services = await stopBatchServices(state, letter)
    const compose = await downCompose(state, letter)
    teardown[letter] = { ...services, ...compose }
  }
  state.evidence.teardown = teardown
}
