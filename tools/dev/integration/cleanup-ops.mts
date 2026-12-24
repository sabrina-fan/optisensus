import { resolve } from 'node:path'
import { pathExists } from './batch-state.mts'
import { inspectBatchPresence, verifyControlsPreserved, type ControlCheck } from './controls.mts'
import {
  dropBatchDatabase,
  inspectBusinessPresence,
  type BusinessPresence,
  type DropDatabaseResult,
} from './fixtures.mts'
import { batchResourceSummary, loadBatch, type BatchContext } from './prepare-ops.mts'
import { invokeRuntimeCli, invokeRuntimeCliCleanup } from './runtime-cli.mts'
import type { RuntimeManifest } from './runtime-files.mts'
import {
  IntegrationError,
  assertPathInside,
  isRecord,
  readEvidenceForRun,
  redactSecrets,
  resolveWorkspace,
  secretValuesOf,
  validateRunId,
  validateTarget,
  type JsonRecord,
} from './safety.mts'

export type CleanupBatchInput = {
  runId: string
  workspace: string
  runtimeRoot: string
  evidencePath: string
  target?: string
}

export type InspectBatchInput = {
  runId: string
  workspace: string
  runtimeRoot: string
}

type CleanupState = {
  context: BatchContext
  runtimeRoot: string
  secretList: readonly string[]
  failures: JsonRecord[]
  runtimeResult: JsonRecord | undefined
  runtimeError: unknown
  dropResult: DropDatabaseResult | undefined
  dropError: unknown
}

type Verification = {
  runtimeInspect: JsonRecord | undefined
  businessPresence: BusinessPresence | undefined
  controls: ControlCheck | undefined
  failures: JsonRecord[]
}

const REMAINING_KEYS = ['executions', 'platformRecords', 'storageRows', 'files', 'redisKeys']
const BUSINESS_KEYS = [
  'authUsers',
  'workspaces',
  'memberships',
  'workbenchEntitlements',
  'projects',
  'assets',
  'assetVersionLinks',
  'assetReferences',
  'budgetAccounts',
  'pricingRules',
  'pricingRuleTerms',
  'businessTasks',
  'businessTaskEvents',
  'budgetReservations',
  'ledgerEntries',
] as const

function failureOf(resource: string, error: unknown): JsonRecord {
  const message = error instanceof Error ? error.message : String(error)
  const code = error instanceof IntegrationError ? error.code : undefined
  return {
    resource,
    ...(code === undefined ? {} : { code }),
    message: message.slice(0, 400),
  }
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function runtimeFailuresOf(state: CleanupState): JsonRecord[] {
  if (state.runtimeError !== undefined) return [failureOf('runtime', state.runtimeError)]
  const result = state.runtimeResult
  if (!result || result.status !== 'failed') return []
  if (!Array.isArray(result.failures) || result.failures.length === 0) {
    return [{ resource: 'runtime', message: '中台清理返回失败但未列出对象' }]
  }
  return result.failures.map((item) => {
    if (!isRecord(item)) return { resource: 'runtime', message: String(item) }
    const resource = typeof item.resource === 'string' ? item.resource : 'unknown'
    const message = typeof item.message === 'string' ? item.message : '未知失败'
    return { resource: `runtime.${resource}`, message }
  })
}

function remainingFailuresOf(inspect: JsonRecord | undefined): JsonRecord[] {
  if (!inspect) return []
  const remaining = isRecord(inspect.remaining) ? inspect.remaining : {}
  const out: JsonRecord[] = []
  for (const key of REMAINING_KEYS) {
    const value = remaining[key]
    if (value !== 0) {
      out.push({
        resource: `runtime.remaining.${key}`,
        message: '清理后仍残留',
        count: value ?? null,
      })
    }
  }
  if (inspect.cleaned !== true) {
    out.push({ resource: 'runtime.cleaned', message: '运行清单未标记为已清理' })
  }
  return out
}

function businessFailuresOf(presence: BusinessPresence | undefined): JsonRecord[] {
  if (!presence) return []
  if (presence.databaseExists) {
    return [{ resource: 'business.database', message: '业务测试数据库仍存在', counts: presence.counts }]
  }
  const out: JsonRecord[] = []
  for (const key of BUSINESS_KEYS) {
    const value = presence.counts[key]
    if (value !== 0) {
      out.push({ resource: `business.remaining.${key}`, message: '清理后仍残留', count: value })
    }
  }
  return out
}

function controlFailuresOf(controls: ControlCheck | undefined, runId: string): JsonRecord[] {
  if (!controls) return []
  const expected = `keep:${runId}`
  const out: JsonRecord[] = []
  if (!controls.postgres.present || controls.postgres.note !== expected) {
    out.push({ resource: 'control.postgres', message: '非测试对照记录未保留' })
  }
  if (!controls.redis.present || controls.redis.value !== expected) {
    out.push({ resource: 'control.redis', message: 'Redis 对照键未保留' })
  }
  if (!controls.file.present || controls.file.content !== expected) {
    out.push({ resource: 'control.file', message: '工作区对照文件未保留或权限不是 600' })
  }
  if (!controls.runtimeRecord.present) {
    out.push({ resource: 'control.runtime', message: '中台对照记录未保留' })
  }
  return out
}

async function directoryFailuresOf(workspace: string, manifest: RuntimeManifest): Promise<JsonRecord[]> {
  const entries: readonly [string, string][] = [
    ['storageRoot', manifest.storageRoot],
    ['tmpDir', manifest.tmpDir],
  ]
  const out: JsonRecord[] = []
  for (const [label, relativePath] of entries) {
    try {
      const path = assertPathInside(
        workspace,
        resolve(workspace, relativePath),
        'PATH_ESCAPE',
        '中台运行目录越出工作区',
      )
      if (await pathExists(path)) {
        out.push({ resource: `runtime.${label}`, message: '清理后临时目录仍存在' })
      }
    } catch (error) {
      out.push(failureOf(`runtime.${label}`, error))
    }
  }
  return out
}

async function executeRuntimeCleanup(state: CleanupState, evidencePath: string): Promise<void> {
  const { context } = state
  try {
    state.runtimeResult = await invokeRuntimeCliCleanup({
      runtimeRoot: state.runtimeRoot,
      workspace: context.workspace,
      runId: context.runId,
      command: 'cleanup',
      adminUrl: context.secrets.adminUrl,
      redisUrl: context.secrets.redisUrl,
      evidence: evidencePath,
      target: context.state.target,
    })
  } catch (error) {
    state.runtimeError = error
  }
  state.failures.push(...runtimeFailuresOf(state))
}

async function executeBusinessDrop(state: CleanupState): Promise<void> {
  const { context } = state
  try {
    state.dropResult = await dropBatchDatabase(
      context.secrets.adminUrl,
      context.runId,
      context.state.databaseName,
    )
  } catch (error) {
    state.dropError = error
    state.failures.push(failureOf('business.database', error))
  }
}

async function verifyCleanup(state: CleanupState): Promise<Verification> {
  const { context } = state
  const controlInput = {
    runId: context.runId,
    workspace: context.workspace,
    adminUrl: context.secrets.adminUrl,
    redisUrl: context.secrets.redisUrl,
    runtimeRoot: state.runtimeRoot,
  }
  const failures: JsonRecord[] = []
  let runtimeInspect: JsonRecord | undefined
  try {
    runtimeInspect = await invokeRuntimeCli({ ...controlInput, command: 'inspect' })
  } catch (error) {
    failures.push(failureOf('runtime.inspect', error))
  }
  let businessPresence: BusinessPresence | undefined
  try {
    businessPresence = await inspectBusinessPresence(
      context.secrets.adminUrl,
      context.secrets.rolePasswords,
      context.state.databaseName,
    )
  } catch (error) {
    failures.push(failureOf('business.inspect', error))
  }
  let controls: ControlCheck | undefined
  try {
    controls = await verifyControlsPreserved(controlInput)
  } catch (error) {
    failures.push(failureOf('control.inspect', error))
  }
  failures.push(...remainingFailuresOf(runtimeInspect))
  failures.push(...businessFailuresOf(businessPresence))
  failures.push(...controlFailuresOf(controls, context.runId))
  failures.push(...(await directoryFailuresOf(context.workspace, context.manifest)))
  return { runtimeInspect, businessPresence, controls, failures }
}

function sealedFailures(failures: readonly JsonRecord[], secrets: readonly string[]): JsonRecord[] {
  const out: JsonRecord[] = []
  for (const failure of failures) {
    const copy: JsonRecord = {}
    for (const [key, value] of Object.entries(failure)) {
      copy[key] = typeof value === 'string' ? redactSecrets(value, secrets) : value
    }
    out.push(copy)
  }
  return out
}

function objectOf(value: unknown): JsonRecord {
  return isRecord(value) ? value : {}
}

function runtimeDeletedOf(result: JsonRecord | undefined): JsonRecord {
  const deleted = objectOf(result ? result.deleted : undefined)
  return {
    records: numberOrZero(deleted.records),
    storageRows: numberOrZero(deleted.storageRows),
    files: numberOrZero(deleted.files),
    redisKeys: numberOrZero(deleted.redisKeys),
  }
}

function alreadyCleanOf(state: CleanupState): boolean {
  if (state.runtimeError !== undefined || state.dropError !== undefined) return false
  const result = state.runtimeResult
  if (!result) return false
  if (result.status !== 'ok' || result.alreadyClean !== true) return false
  return state.dropResult?.alreadyAbsent === true
}

function runtimeSectionOf(result: JsonRecord | undefined, deleted: JsonRecord): JsonRecord {
  const status = result ? result.status : null
  return {
    cleanupStatus: typeof status === 'string' ? status : null,
    cleanupAlreadyClean: result?.alreadyClean === true,
    cleanupDeleted: deleted,
    inspect: null,
  }
}

function businessSectionOf(state: CleanupState): JsonRecord {
  return {
    databaseName: state.context.state.databaseName,
    dropped: state.dropResult?.dropped === true,
    alreadyAbsent: state.dropResult?.alreadyAbsent === true,
  }
}

function remainingOf(verified: Verification): JsonRecord {
  let runtimeRemaining: unknown = null
  if (verified.runtimeInspect) {
    const raw = verified.runtimeInspect.remaining
    runtimeRemaining = isRecord(raw) ? raw : null
  }
  let businessDatabaseExists: boolean | null = null
  if (verified.businessPresence) businessDatabaseExists = verified.businessPresence.databaseExists
  return {
    runtime: runtimeRemaining,
    businessDatabaseExists,
    controlsPass: verified.controls ? verified.controls.pass : false,
  }
}

function cleanupResultOf(input: {
  state: CleanupState
  verified: Verification
  failures: JsonRecord[]
}): JsonRecord {
  const { state, verified, failures } = input
  const runtimeDeleted = runtimeDeletedOf(state.runtimeResult)
  const runtimeSection = runtimeSectionOf(state.runtimeResult, runtimeDeleted)
  runtimeSection.inspect = verified.runtimeInspect ?? null
  return {
    status: failures.length === 0 ? 'ok' : 'failed',
    alreadyClean: alreadyCleanOf(state),
    testRunId: state.context.runId,
    target: state.context.state.target,
    deleted: {
      runtime: runtimeDeleted,
      businessDatabaseDropped: state.dropResult?.dropped === true,
    },
    runtime: runtimeSection,
    businessDatabase: businessSectionOf(state),
    controls: verified.controls ?? null,
    remaining: remainingOf(verified),
    failures,
  }
}

export async function cleanupBatch(input: CleanupBatchInput): Promise<JsonRecord> {
  validateTarget(input.target)
  const runId = validateRunId(input.runId)
  const workspace = resolveWorkspace(input.workspace, 'workspace')
  await readEvidenceForRun(input.evidencePath, runId)
  const context = await loadBatch(runId, workspace)
  const state: CleanupState = {
    context,
    runtimeRoot: input.runtimeRoot,
    secretList: secretValuesOf(context.secrets, context.runtimeSecrets),
    failures: [],
    runtimeResult: undefined,
    runtimeError: undefined,
    dropResult: undefined,
    dropError: undefined,
  }
  await executeRuntimeCleanup(state, input.evidencePath)
  await executeBusinessDrop(state)
  const verified = await verifyCleanup(state)
  state.failures.push(...verified.failures)
  const failures = sealedFailures(state.failures, state.secretList)
  return cleanupResultOf({ state, verified, failures })
}

export async function inspectBatch(input: InspectBatchInput): Promise<JsonRecord> {
  const runId = validateRunId(input.runId)
  const workspace = resolveWorkspace(input.workspace, 'workspace')
  const context = await loadBatch(runId, workspace)
  const presence = await inspectBatchPresence(
    {
      runId: context.runId,
      workspace: context.workspace,
      adminUrl: context.secrets.adminUrl,
      redisUrl: context.secrets.redisUrl,
      runtimeRoot: input.runtimeRoot,
    },
    context.secrets.rolePasswords,
    context.state.databaseName,
  )
  return {
    status: 'ok',
    testRunId: context.runId,
    target: context.state.target,
    resources: batchResourceSummary(context),
    runtime: presence.runtime,
    business: presence.business,
    storageFiles: presence.storageFiles,
    tmpFiles: presence.tmpFiles,
    controls: presence.controls,
    started: context.state.started === true,
    servicePids: context.state.servicePids ?? {},
  }
}
