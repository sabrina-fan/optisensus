import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { JsonRecord } from '../integration/safety.mts'
import { writeJson } from '../integration/safety.mts'
import { cleanupBatch } from '../integration/cleanup-ops.mts'
import { stopTopologyServices, stopDataContainers, type RecoveryEnvironment } from './context.mts'
import { inspectRecoveryComposeResources } from './compose.mts'
import { pathExists, pidAlive, portOpen } from './files.mts'
import { nowIso, recordCheck, type DrillState } from './state.mts'

type ServiceSnapshot = {
  readonly pids: Record<string, number>
  readonly proxyPort: number | undefined
}

function serviceSnapshot(env: RecoveryEnvironment): ServiceSnapshot {
  if (env.running === undefined) return { pids: {}, proxyPort: undefined }
  return {
    pids: { ...env.running.pids },
    proxyPort: Number(new URL(env.running.proxy.url).port),
  }
}

async function writePreCleanupWitness(state: DrillState): Promise<string> {
  const path = resolve(state.env.runRoot, 'pre-cleanup-evidence.json')
  try {
    await writeJson(path, {
      testRunId: state.env.runId,
      kind: 'qa-recovery-pre-cleanup',
      generatedAt: nowIso(),
      checks: state.checks.length,
      failed: state.failure !== undefined,
    })
  } catch {
    // Pre-cleanup witness best effort; reported below.
  }
  return path
}

async function openPortsOf(ports: readonly number[]): Promise<number[]> {
  const open: number[] = []
  for (const port of ports) {
    if (await portOpen(port)) open.push(port)
  }
  return open
}

async function stopServicesAndCheck(
  state: DrillState,
  env: RecoveryEnvironment,
  snapshot: ServiceSnapshot,
): Promise<void> {
  try {
    const results = await stopTopologyServices(env)
    const alivePids = Object.entries(snapshot.pids)
      .filter(([, pid]) => pidAlive(pid))
      .map(([name]) => name)
    const portList = [
      ...Object.values(env.servicePorts),
      ...(snapshot.proxyPort === undefined ? [] : [snapshot.proxyPort]),
    ]
    const openServicePorts = await openPortsOf(portList)
    state.phases.stopServices = { results, after: { alivePids, openServicePorts } }
    recordCheck(
      state,
      '服务进程全部停止',
      results.every((entry) => entry.stopped) && alivePids.length === 0,
      `alive=${alivePids.join(',') || '无'}`,
    )
    recordCheck(
      state,
      '服务与代理端口全部关闭',
      openServicePorts.length === 0,
      `open=${openServicePorts.join(',') || '无'}`,
    )
  } catch (error) {
    state.phases.stopServices = {
      error: error instanceof Error ? error.message.slice(0, 300) : String(error),
    }
    recordCheck(
      state,
      '服务进程与代理停止成功',
      false,
      String((error as Error).message ?? error).slice(0, 200),
    )
  }
}

async function runBatchCleanup(
  state: DrillState,
  env: RecoveryEnvironment,
  preCleanupPath: string,
): Promise<JsonRecord | undefined> {
  try {
    const cleanup = await cleanupBatch({
      runId: env.runId,
      workspace: env.workspaceA,
      runtimeRoot: env.runtimeRoot,
      evidencePath: preCleanupPath,
      target: 'local-synthetic',
    })
    state.phases.cleanup = cleanup
    recordCheck(state, '临时测试数据清理通过', cleanup.status === 'ok', `status=${String(cleanup.status)}`)
    return cleanup
  } catch (error) {
    state.phases.cleanup = {
      status: 'failed',
      error: error instanceof Error ? error.message.slice(0, 400) : String(error).slice(0, 400),
    }
    recordCheck(state, '临时测试数据清理通过', false, String((error as Error).message ?? error).slice(0, 200))
    return undefined
  }
}

async function stopComposeAndVerifyResources(state: DrillState, env: RecoveryEnvironment): Promise<void> {
  try {
    await stopDataContainers(env, true)
  } catch (error) {
    state.phases.stopCompose = {
      error: error instanceof Error ? error.message.slice(0, 300) : String(error),
    }
    recordCheck(
      state,
      '临时数据容器与卷清理命令成功',
      false,
      String((error as Error).message ?? error).slice(0, 200),
    )
  }
  try {
    const resources = await inspectRecoveryComposeResources(env.runId, env.dbPorts, env.passwords)
    const dbOpenPorts = await openPortsOf([env.dbPorts.postgresPort, env.dbPorts.redisPort])
    state.phases.finalResources = { ...resources, dbOpenPorts }
    const clean =
      resources.containers.length === 0 && resources.volumes.length === 0 && resources.networks.length === 0
    recordCheck(state, '临时容器、卷与网络无残留', clean, JSON.stringify(resources))
    recordCheck(
      state,
      '数据容器端口关闭无 portproxy 残留',
      dbOpenPorts.length === 0,
      `open=${dbOpenPorts.join(',') || '无'}`,
    )
  } catch (error) {
    state.phases.finalResources = {
      error: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
    }
    recordCheck(
      state,
      '临时容器、卷与网络无残留',
      false,
      String((error as Error).message ?? error).slice(0, 200),
    )
  }
}

async function removeRunRoot(state: DrillState, env: RecoveryEnvironment): Promise<void> {
  if (state.options.keepWorkdir) {
    state.phases.runRootRemoval = { removed: false, keptForDebug: true }
    return
  }
  await rm(env.runRoot, { recursive: true, force: true }).catch(() => undefined)
  const removed = !(await pathExists(env.runRoot))
  state.phases.runRootRemoval = { removed }
  recordCheck(state, '运行工作区与临时盘已移除', removed)
}

export async function performCleanup(state: DrillState): Promise<JsonRecord | undefined> {
  const env = state.env
  const snapshot = serviceSnapshot(env)
  const preCleanupPath = await writePreCleanupWitness(state)
  await stopServicesAndCheck(state, env, snapshot)
  const cleaned = await runBatchCleanup(state, env, preCleanupPath)
  await stopComposeAndVerifyResources(state, env)
  await removeRunRoot(state, env)
  return cleaned
}
