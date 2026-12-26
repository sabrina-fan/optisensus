import { requireWorkerKeys } from './batch-state.mts'
import { prepareBrowserVersions } from './browser-fixture.mts'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { inspectBatch } from './cleanup-ops.mts'
import { runBrowserFlow } from './browser.mts'
import { runPreflight } from './preflight.mts'
import { batchResourceSummary, loadBatch, prepareBatch } from './prepare-ops.mts'
import { verifyRefusals } from './refusals.mts'
import { assertIdempotentPrepare, inspectSummary, intactInspectIssues } from './run-check.mts'
import { cleanupAndVerify, teardown } from './run-cleanup.mts'
import {
  preflightRecord,
  recordFailure,
  summaryOf,
  writeFinalEvidence,
  writePreCleanupEvidence,
  buildFinalEvidence,
} from './run-evidence.mts'
import { BATCH_LETTERS, contextOf, type BatchLetter, type RunState } from './run-types.mts'
import { runtimeEvidencePath } from './runtime-files.mts'
import {
  IntegrationError,
  RUN_ID_PATTERN,
  ensureDir,
  secretValuesOf,
  validateRunId,
  validateTarget,
  type JsonRecord,
} from './safety.mts'
import { serviceUrls } from './service-env.mts'
import { startBatchServices, type StartedBatchServices } from './services.mts'
import { assertBatchIsolation, verifyBatch } from './verify-batch.mts'

export type RunIntegrationInput = {
  repoRoot: string
  runtimeRoot: string
  workdir?: string | undefined
  evidenceDir?: string | undefined
  baseRunId?: string | undefined
  target?: string | undefined
  skipBrowser?: boolean | undefined
}

function deriveBaseRunId(raw: string | undefined): string {
  if (raw === undefined || raw.trim().length === 0) {
    return `base008-${randomBytes(3).toString('hex')}`
  }
  const base = validateRunId(raw)
  if (!RUN_ID_PATTERN.test(`${base}-a`) || !RUN_ID_PATTERN.test(`${base}-b`)) {
    throw new IntegrationError('RUN_ID_INVALID', '基础 testRunId 需不超过 30 位，才能派生两个隔离批次')
  }
  return base
}

function createState(
  input: RunIntegrationInput,
  target: 'local-synthetic',
  baseRunId: string,
  repoRoot: string,
  runtimeRoot: string,
): RunState {
  const workdir = resolve(input.workdir ?? resolve(repoRoot, '.cache/integration', baseRunId))
  const evidenceDir = resolve(input.evidenceDir ?? resolve(repoRoot, '.scratch/delivery/evidence/base-008'))
  return {
    repoRoot,
    runtimeRoot,
    workdir,
    evidenceDir,
    baseRunId,
    target,
    batch: {
      a: { runId: `${baseRunId}-a`, workspace: resolve(workdir, 'batches', 'a') },
      b: { runId: `${baseRunId}-b`, workspace: resolve(workdir, 'batches', 'b') },
    },
    prepared: { a: false, b: false },
    contexts: {},
    services: {},
    evidence: {},
    failures: [],
    preCleanupEvidence: {},
    secretList: [],
    startedAt: new Date().toISOString(),
  }
}

function refreshSecrets(state: RunState): void {
  const values = new Set(state.secretList)
  for (const letter of BATCH_LETTERS) {
    const context = state.contexts[letter]
    if (context === undefined) continue
    for (const value of secretValuesOf(context.secrets, context.runtimeSecrets)) values.add(value)
  }
  state.secretList = [...values].sort((left, right) => right.length - left.length)
}

async function prepareLetter(state: RunState, letter: BatchLetter, used: Set<number>): Promise<JsonRecord> {
  const slot = state.batch[letter]
  const summary = await prepareBatch({
    runId: slot.runId,
    workspace: slot.workspace,
    repoRoot: state.repoRoot,
    runtimeRoot: state.runtimeRoot,
    target: state.target,
    usedPorts: used,
  })
  state.prepared[letter] = true
  state.contexts[letter] = await loadBatch(slot.runId, slot.workspace)
  refreshSecrets(state)
  return summary
}

async function preparePhase(state: RunState): Promise<void> {
  const firstUsed = new Set<number>()
  const firstA = await prepareLetter(state, 'a', firstUsed)
  const firstB = await prepareLetter(state, 'b', firstUsed)
  const secondUsed = new Set<number>()
  const secondA = await prepareLetter(state, 'a', secondUsed)
  const secondB = await prepareLetter(state, 'b', secondUsed)
  state.evidence.prepare = { a: firstA, b: firstB }
  state.evidence.idempotency = {
    a: assertIdempotentPrepare(firstA, secondA),
    b: assertIdempotentPrepare(firstB, secondB),
  }
  state.evidence.inventory = {
    a: batchResourceSummary(contextOf(state, 'a')),
    b: batchResourceSummary(contextOf(state, 'b')),
  }
}

async function startOne(
  state: RunState,
  letter: BatchLetter,
  browserProxy: boolean,
): Promise<StartedBatchServices> {
  const context = contextOf(state, letter)
  const started = await startBatchServices({
    runId: context.runId,
    workspace: context.workspace,
    runtimeRoot: state.runtimeRoot,
    repoRoot: state.repoRoot,
    databaseName: context.state.databaseName,
    ports: context.state.ports,
    secrets: context.secrets,
    manifest: context.manifest,
    runtimeSecrets: context.runtimeSecrets,
    browserProxy,
    mode: 'managed',
  })
  state.services[letter] = started
  return started
}

async function startPhase(state: RunState, browser: boolean): Promise<void> {
  const services: JsonRecord = {}
  for (const letter of BATCH_LETTERS) {
    const started = await startOne(state, letter, browser && letter === 'a')
    services[letter] = {
      order: started.order,
      checks: started.checks,
      urls: started.urls,
      pids: started.pids,
    }
  }
  state.evidence.services = services
}

async function verifyPhase(state: RunState): Promise<void> {
  const verification: JsonRecord = {}
  for (const letter of BATCH_LETTERS) {
    verification[letter] = await verifyBatch({ context: contextOf(state, letter) })
    state.evidence.verification = verification
  }
  state.evidence.isolation = assertBatchIsolation(contextOf(state, 'a'), contextOf(state, 'b'))
}

async function browserPhase(state: RunState, skip: boolean): Promise<void> {
  if (skip) {
    state.evidence.browser = { status: 'skipped', reason: '--skip-browser' }
    return
  }
  const context = contextOf(state, 'a')
  const scope = context.state.scopes.find((item) => item.identityKey === 'multi' && item.workbench === 'ic')
  if (scope === undefined) throw new IntegrationError('SCOPE_MISSING', '缺少多工作台 IC 合成范围')
  const urls = serviceUrls(context.state.ports)
  const versions = await prepareBrowserVersions(context, scope, urls.platformApi)
  const flow = await runBrowserFlow({
    versions,
    webUrl: urls.web,
    platformBaseUrl: urls.platformApi,
    runId: context.runId,
    manifest: context.manifest,
    workerPrivateKey: requireWorkerKeys(context.secrets).browser,
    workspaceId: scope.workspaceId,
    workbench: scope.workbench,
    projectId: scope.projectId,
    ownerNamespace: scope.ownerNamespace,
    actorId: scope.userId,
    email: scope.email,
    password: context.secrets.identityPasswords.multi,
    evidenceDir: state.evidenceDir,
    redactionSecrets: state.secretList,
  })
  state.evidence.browser = {
    status: 'ok',
    scope: {
      identityKey: scope.identityKey,
      email: scope.email,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      projectId: scope.projectId,
      assetId: scope.assetId,
      assetName: scope.assetName,
      ownerNamespace: scope.ownerNamespace,
      versions,
    },
    ...flow,
  }
}

async function afterRefusalsCheck(state: RunState): Promise<JsonRecord> {
  const after: JsonRecord = {}
  for (const letter of BATCH_LETTERS) {
    const context = contextOf(state, letter)
    try {
      const inspect = await inspectBatch({
        runId: context.runId,
        workspace: context.workspace,
        runtimeRoot: state.runtimeRoot,
      })
      const summary = inspectSummary(inspect)
      after[letter] = { summary, controls: inspect.controls }
      for (const item of intactInspectIssues(`${letter}.afterRefusals`, summary)) {
        state.failures.push({ phase: 'refusals-integrity', ...item })
      }
    } catch (error) {
      recordFailure(state, 'refusals-integrity', `${letter}.inspect`, error)
      after[letter] = null
    }
  }
  return after
}

async function refusalsPhase(state: RunState): Promise<void> {
  const refusals = await verifyRefusals({
    repoRoot: state.repoRoot,
    runtimeRoot: state.runtimeRoot,
    workdir: state.workdir,
    batchA: {
      runId: state.batch.a.runId,
      workspace: state.batch.a.workspace,
      evidence: runtimeEvidencePath(state.batch.a.workspace),
    },
    batchB: {
      runId: state.batch.b.runId,
      workspace: state.batch.b.workspace,
      evidence: runtimeEvidencePath(state.batch.b.workspace),
    },
  })
  state.evidence.refusals = refusals
  if (refusals.status !== 'ok') {
    const failed = Array.isArray(refusals.failedNames) ? refusals.failedNames.join(', ') : ''
    state.failures.push({
      phase: 'refusals',
      resource: 'refusals',
      message: `误指生产或无标识场景未全部拒绝：${failed.slice(0, 240)}`,
    })
  }
  state.evidence.afterRefusals = await afterRefusalsCheck(state)
}

export async function runIntegration(input: RunIntegrationInput): Promise<JsonRecord> {
  const target = validateTarget(input.target)
  const repoRoot = resolve(input.repoRoot)
  const runtimeRoot = resolve(input.runtimeRoot)
  const baseRunId = deriveBaseRunId(input.baseRunId)
  const state = createState(input, target, baseRunId, repoRoot, runtimeRoot)
  const preflight = await runPreflight(repoRoot, runtimeRoot)
  state.evidence.preflight = preflightRecord(preflight)
  if (preflight.status !== 'ok') {
    state.failures.push({
      phase: 'preflight',
      resource: 'preflight',
      message: `缺少依赖或构建产物：${preflight.missingChecks.join(', ')}`,
      missingChecks: preflight.missingChecks,
    })
    const evidence = buildFinalEvidence(state)
    await writeFinalEvidence(state, evidence)
    return summaryOf(buildFinalEvidence(state))
  }
  await ensureDir(state.workdir, 0o700)
  try {
    await preparePhase(state)
    await startPhase(state, !input.skipBrowser)
    await verifyPhase(state)
    await browserPhase(state, input.skipBrowser === true)
    await refusalsPhase(state)
  } catch (error) {
    recordFailure(state, 'run-phases', 'phases', error)
  }
  try {
    await writePreCleanupEvidence(state)
  } catch (error) {
    recordFailure(state, 'pre-cleanup-evidence', 'evidence', error)
  }
  try {
    await cleanupAndVerify(state)
  } catch (error) {
    recordFailure(state, 'cleanup', 'cleanup', error)
  }
  try {
    await teardown(state)
  } catch (error) {
    recordFailure(state, 'teardown', 'teardown', error)
  }
  let writeFailed = false
  try {
    await writeFinalEvidence(state, buildFinalEvidence(state))
  } catch (error) {
    writeFailed = true
    recordFailure(state, 'final-evidence', 'evidence', error)
  }
  const finalEvidence = buildFinalEvidence(state)
  return { ...summaryOf(finalEvidence), ...(writeFailed ? { finalEvidenceWriteFailed: true } : {}) }
}
