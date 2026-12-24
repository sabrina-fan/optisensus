import { resolve } from 'node:path'
import { inspectBatch } from './cleanup-ops.mts'
import { writeSafeEvidence } from './evidence.mts'
import { batchResourceSummary } from './prepare-ops.mts'
import { runtimeEvidencePath } from './runtime-files.mts'
import { isRecord, type JsonRecord } from './safety.mts'
import { BATCH_LETTERS, errorRecord, type BatchLetter, type RunState } from './run-types.mts'
import { intactInspectIssues, inspectSummary } from './run-check.mts'

export function preflightRecord(
  preflight: Awaited<ReturnType<typeof import('./preflight.mts').runPreflight>>,
): JsonRecord {
  return {
    status: preflight.status,
    missingChecks: preflight.missingChecks,
    doctor: {
      ok: preflight.doctor.ok,
      exitCode: preflight.doctor.exitCode,
      failedChecks: preflight.doctor.failedChecks,
      checks: preflight.doctor.checks,
    },
    contract: { ok: preflight.contract.ok, exitCode: preflight.contract.exitCode },
    artifacts: preflight.artifacts,
  }
}

export function recordFailure(state: RunState, phase: string, resource: string, error: unknown): void {
  state.failures.push(errorRecord(phase, resource, error, state.secretList))
}

function phaseValue(state: RunState, key: string, letter: BatchLetter): unknown {
  const group = state.evidence[key]
  return isRecord(group) ? group[letter] : undefined
}

async function inspectSafely(
  state: RunState,
  letter: BatchLetter,
  phase: string,
): Promise<JsonRecord | undefined> {
  const context = state.contexts[letter]
  if (context === undefined) return undefined
  try {
    const inspect = await inspectBatch({
      runId: context.runId,
      workspace: context.workspace,
      runtimeRoot: state.runtimeRoot,
    })
    const summary = inspectSummary(inspect)
    state.evidence.preCleanupInspect = {
      ...(isRecord(state.evidence.preCleanupInspect) ? state.evidence.preCleanupInspect : {}),
      [letter]: { summary, controls: inspect.controls },
    }
    if (state.failures.length === 0) {
      for (const item of intactInspectIssues(`${letter}.preCleanup`, summary)) {
        state.failures.push({ phase, ...item })
      }
    }
    return inspect
  } catch (error) {
    recordFailure(state, phase, `${letter}.inspect`, error)
    return undefined
  }
}

function batchEvidencePayload(
  state: RunState,
  letter: BatchLetter,
  inspect: JsonRecord | undefined,
  generatedAt: string,
): JsonRecord {
  const context = state.contexts[letter]
  if (context === undefined) return {}
  const inspection = isRecord(state.evidence.preCleanupInspect)
    ? state.evidence.preCleanupInspect[letter]
    : undefined
  return {
    testRunId: context.runId,
    target: state.target,
    kind: 'optisensus-integration-pre-cleanup-evidence',
    generatedAt,
    baseRunId: state.baseRunId,
    batch: letter,
    resources: batchResourceSummary(context),
    idempotency: phaseValue(state, 'idempotency', letter),
    services: phaseValue(state, 'services', letter),
    verification: phaseValue(state, 'verification', letter),
    preflight: state.evidence.preflight,
    isolation: state.evidence.isolation,
    refusals: state.evidence.refusals,
    afterRefusals: state.evidence.afterRefusals,
    browser: letter === 'a' ? state.evidence.browser : undefined,
    preCleanupInspect: inspection,
    inspectedAt: inspect === undefined ? undefined : generatedAt,
    failures: state.failures,
  }
}

async function writeBatchPreCleanup(
  state: RunState,
  letter: BatchLetter,
  generatedAt: string,
): Promise<void> {
  const context = state.contexts[letter]
  if (context === undefined) return
  const inspect = await inspectSafely(state, letter, 'pre-cleanup-inspect')
  const payload = batchEvidencePayload(state, letter, inspect, generatedAt)
  const fileName = `base-008-integration-${letter}-pre-cleanup.json`
  const filePath = resolve(state.evidenceDir, fileName)
  await writeSafeEvidence(filePath, payload, state.secretList)
  await writeSafeEvidence(runtimeEvidencePath(context.workspace), payload, state.secretList)
  state.preCleanupEvidence[letter] = filePath
}

export async function writePreCleanupEvidence(state: RunState): Promise<void> {
  const generatedAt = new Date().toISOString()
  await writeBatchPreCleanup(state, 'a', generatedAt)
  await writeBatchPreCleanup(state, 'b', generatedAt)
  const files: JsonRecord = {}
  for (const letter of BATCH_LETTERS) {
    if (state.preCleanupEvidence[letter] !== undefined) {
      files[letter] = `base-008-integration-${letter}-pre-cleanup.json`
    }
  }
  state.evidence.preCleanup = { generatedAt, files }
  const combined = {
    kind: 'optisensus-integration-pre-cleanup-evidence',
    baseRunId: state.baseRunId,
    testRunIds: { a: state.batch.a.runId, b: state.batch.b.runId },
    generatedAt,
    failures: state.failures,
    evidence: state.evidence,
  }
  await writeSafeEvidence(
    resolve(state.evidenceDir, 'integration-evidence.pre-cleanup.json'),
    combined,
    state.secretList,
  )
}

export function buildFinalEvidence(state: RunState): JsonRecord {
  const generatedAt = new Date().toISOString()
  const startedMs = Date.parse(state.startedAt)
  return {
    status: state.failures.length === 0 ? 'ok' : 'failed',
    testRunId: state.baseRunId,
    testRunIds: { a: state.batch.a.runId, b: state.batch.b.runId },
    target: state.target,
    generatedAt,
    startedAt: state.startedAt,
    durationMs: Number.isFinite(startedMs) ? Date.parse(generatedAt) - startedMs : null,
    workdir: state.workdir,
    evidenceDir: state.evidenceDir,
    failures: state.failures,
    ...state.evidence,
  }
}

function browserSummary(browser: unknown): JsonRecord | undefined {
  if (!isRecord(browser)) return undefined
  const usage = (value: unknown): JsonRecord => {
    if (!isRecord(value)) return {}
    return {
      counts: value.counts,
      totals: value.totals,
      accounts: value.accounts,
      reservations: value.reservations,
      ledgerEntries: value.ledgerEntries,
    }
  }
  return {
    status: browser.status,
    scope: browser.scope,
    screenshots: browser.screenshots,
    snapshot: browser.snapshot,
    task: browser.task,
    preProviderUsage: usage(browser.preProviderUsage),
    provider: browser.provider,
    settled: isRecord(browser.settled)
      ? { ...browser.settled, usageSummary: usage(browser.settled.usageSummary) }
      : browser.settled,
    repeated: isRecord(browser.repeated)
      ? { ...browser.repeated, usageSummary: usage(browser.repeated.usageSummary) }
      : browser.repeated,
    blockedExternalHosts: browser.blockedExternalHosts,
  }
}

function cleanupSummary(cleanup: unknown): JsonRecord | undefined {
  if (!isRecord(cleanup)) return undefined
  const out: JsonRecord = {}
  for (const letter of BATCH_LETTERS) {
    const item = cleanup[letter]
    if (!isRecord(item)) continue
    const summarize = (value: unknown): unknown =>
      isRecord(value)
        ? {
            status: value.status,
            alreadyClean: value.alreadyClean,
            deleted: value.deleted,
            remaining: value.remaining,
            controlsPass: isRecord(value.controls) ? value.controls.pass : null,
            failures: value.failures,
            businessDatabase: value.businessDatabase,
          }
        : value
    out[letter] = {
      first: summarize(item.first),
      second: summarize(item.second),
      issues: item.issues,
    }
  }
  return out
}

function recordByKey(value: unknown, key: string): JsonRecord | undefined {
  if (!isRecord(value)) return undefined
  const nested = value[key]
  return isRecord(nested) ? nested : undefined
}

function arrayByKey(value: unknown, key: string): unknown[] {
  if (!isRecord(value)) return []
  const nested = value[key]
  return Array.isArray(nested) ? nested : []
}

function refusalSummary(evidence: JsonRecord): JsonRecord | null {
  const refusals = evidence.refusals
  if (!isRecord(refusals)) return null
  return {
    status: refusals.status,
    allRejected: refusals.allRejected,
    count: refusals.count,
    failedNames: refusals.failedNames,
  }
}

function preflightFields(evidence: JsonRecord): JsonRecord {
  const preflight = evidence.preflight
  const doctor = recordByKey(preflight, 'doctor')
  return {
    missingChecks: arrayByKey(preflight, 'missingChecks'),
    doctorFailedChecks: arrayByKey(doctor, 'failedChecks'),
  }
}

function orNull(value: unknown): unknown {
  return value === undefined ? null : value
}

function evidenceFilesSummary(preCleanup: unknown): JsonRecord {
  if (preCleanup === null || preCleanup === undefined) {
    return { preCleanup: null, perBatchPreCleanup: null }
  }
  return {
    preCleanup: 'integration-evidence.pre-cleanup.json',
    perBatchPreCleanup: {
      a: 'base-008-integration-a-pre-cleanup.json',
      b: 'base-008-integration-b-pre-cleanup.json',
    },
  }
}

function screenshotsOf(evidence: JsonRecord): unknown {
  const browser = recordByKey(evidence, 'browser')
  return orEmpty(browser?.screenshots)
}

function orEmpty(value: unknown): unknown {
  return value === undefined ? {} : value
}

export function summaryOf(evidence: JsonRecord): JsonRecord {
  const preCleanup = orNull(evidence.preCleanup)
  return {
    status: evidence.status,
    testRunId: evidence.testRunId,
    testRunIds: evidence.testRunIds,
    target: evidence.target,
    workdir: evidence.workdir,
    evidenceDir: evidence.evidenceDir,
    generatedAt: evidence.generatedAt,
    durationMs: evidence.durationMs,
    ...preflightFields(evidence),
    idempotency: orNull(evidence.idempotency),
    verification: orNull(evidence.verification),
    isolation: orNull(evidence.isolation),
    browser: orNull(browserSummary(evidence.browser)),
    refusals: refusalSummary(evidence),
    afterRefusals: orNull(evidence.afterRefusals),
    preCleanup,
    cleanup: orNull(cleanupSummary(evidence.cleanup)),
    finalChecks: orNull(evidence.finalChecks),
    teardown: orNull(evidence.teardown),
    failures: evidence.failures,
    failuresCount: arrayByKey(evidence, 'failures').length,
    evidenceFiles: { final: 'integration-evidence.json', ...evidenceFilesSummary(preCleanup) },
    screenshots: screenshotsOf(evidence),
  }
}

export async function writeFinalEvidence(state: RunState, evidence: JsonRecord): Promise<string> {
  const path = resolve(state.evidenceDir, 'integration-evidence.json')
  return writeSafeEvidence(path, evidence, state.secretList)
}
