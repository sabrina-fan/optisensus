import { writeBatchState } from './batch-state.mts'
import { stopComposeProject } from './compose.mts'
import { cleanupBatch, inspectBatch } from './cleanup-ops.mts'
import { loadBatch, prepareBatch } from './prepare-ops.mts'
import type { JsonRecord } from './safety.mts'
import { startBatchServices, stopServicePids } from './services.mts'
import { verifyBatch } from './verify-batch.mts'

export type BatchCommandInput = {
  runId?: string | undefined
  workspace?: string | undefined
  repoRoot: string
  runtimeRoot: string
  target?: string | undefined
}

export async function prepareCommand(input: BatchCommandInput): Promise<JsonRecord> {
  return prepareBatch({
    runId: input.runId ?? '',
    workspace: input.workspace ?? '',
    repoRoot: input.repoRoot,
    runtimeRoot: input.runtimeRoot,
    ...(input.target === undefined ? {} : { target: input.target }),
  })
}

export async function seedCommand(input: BatchCommandInput): Promise<JsonRecord> {
  const summary = await prepareCommand(input)
  return { ...summary, command: 'seed' }
}

export async function startCommand(input: BatchCommandInput): Promise<JsonRecord> {
  const context = await loadBatch(input.runId ?? '', input.workspace ?? '')
  const started = await startBatchServices({
    runId: context.runId,
    workspace: context.workspace,
    runtimeRoot: input.runtimeRoot,
    repoRoot: input.repoRoot,
    databaseName: context.state.databaseName,
    ports: context.state.ports,
    secrets: context.secrets,
    manifest: context.manifest,
    runtimeSecrets: context.runtimeSecrets,
    mode: 'detached',
  })
  await writeBatchState(context.workspace, {
    ...context.state,
    started: true,
    servicePids: started.pids,
  })
  return {
    status: 'ok',
    testRunId: context.runId,
    mode: 'detached',
    order: started.order,
    checks: started.checks,
    urls: started.urls,
    pids: started.pids,
  }
}

export async function stopCommand(input: BatchCommandInput): Promise<JsonRecord> {
  const context = await loadBatch(input.runId ?? '', input.workspace ?? '')
  const stopped = await stopServicePids(context.state.servicePids ?? {})
  await writeBatchState(context.workspace, {
    ...context.state,
    started: false,
    servicePids: {},
  })
  return { status: 'ok', testRunId: context.runId, stopped }
}

export async function downCommand(input: BatchCommandInput): Promise<JsonRecord> {
  const context = await loadBatch(input.runId ?? '', input.workspace ?? '')
  const stopped = await stopServicePids(context.state.servicePids ?? {})
  await writeBatchState(context.workspace, {
    ...context.state,
    started: false,
    servicePids: {},
  })
  await stopComposeProject(context.runId, {
    postgresPassword: context.secrets.postgresPassword,
    redisPassword: context.secrets.redisPassword,
  })
  return { status: 'ok', testRunId: context.runId, stopped, compose: 'down' }
}

export async function inspectCommand(input: BatchCommandInput): Promise<JsonRecord> {
  return inspectBatch({
    runId: input.runId ?? '',
    workspace: input.workspace ?? '',
    runtimeRoot: input.runtimeRoot,
  })
}

export async function cleanupCommand(
  input: BatchCommandInput & { evidencePath: string },
): Promise<JsonRecord> {
  return cleanupBatch({
    runId: input.runId ?? '',
    workspace: input.workspace ?? '',
    runtimeRoot: input.runtimeRoot,
    evidencePath: input.evidencePath,
    ...(input.target === undefined ? {} : { target: input.target }),
  })
}

export async function verifyCommand(input: BatchCommandInput): Promise<JsonRecord> {
  const context = await loadBatch(input.runId ?? '', input.workspace ?? '')
  return verifyBatch({ context })
}
