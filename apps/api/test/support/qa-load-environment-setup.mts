import { createPublicKey } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { loadBatch, prepareBatch, type BatchContext } from '../../../../tools/dev/integration/prepare-ops.mts'
import { validateRunId } from '../../../../tools/dev/integration/safety.mts'
import { closeResources, failWithCleanup, onceCleanup, type CleanupStep } from './startup-cleanup.mts'
import { workerWorkDir } from '../../../../tools/dev/integration/service-env.mts'
import { startMp005Simulator, type Mp005Simulator } from './mp-005-simulator.mts'
import { startProviderProxy, type ProviderProxy } from './qa-load-provider-proxy.mts'
import type { QaLoadDirs, QaLoadEnvironment, QaLoadEnvironmentOptions } from './qa-load-environment-types.mts'

export type QaLoadSetup = {
  defer(step: CleanupStep): void
  dispose: () => Promise<void>
  runId: string
  repoRoot: string
  runtimeRoot: string
  workspace: string
  context: BatchContext
  dirs: QaLoadDirs
  urls: QaLoadEnvironment['urls']
  simulator: Mp005Simulator
  provider: ProviderProxy
}

export function defaultRuntimeRoot(repoRoot: string): string {
  const configured = process.env.OPTISENSUS_RUNTIME_ROOT
  if (configured !== undefined && configured.length > 0) return resolve(configured)
  for (const candidate of [
    resolve(repoRoot, '..', 'tc-agent-runtime'),
    resolve(repoRoot, '..', '..', '..', 'tc-agent-runtime'),
  ]) {
    if (existsSync(resolve(candidate, 'platform/scripts/integration.mjs'))) return candidate
  }
  return resolve(repoRoot, '..', 'tc-agent-runtime')
}

function newRunId(): string {
  const day = new Date().toISOString().slice(2, 10).replaceAll('-', '')
  const suffix = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0')
  return `qaload-${day}-${suffix}`
}

async function createDirs(workspace: string, storage: string, runtimeTmp: string): Promise<QaLoadDirs> {
  const dirs: QaLoadDirs = {
    cas: resolve(workspace, 'business', 'cas'),
    work: resolve(workspace, 'business', 'work'),
    previewCache: resolve(workspace, 'business', 'preview-cache'),
    businessTmp: resolve(workspace, 'business', 'tmp'),
    workerWork: workerWorkDir(workspace),
    storage,
    runtimeTmp,
  }
  for (const path of Object.values(dirs)) await mkdir(path, { recursive: true, mode: 0o700 })
  return dirs
}

async function startSyntheticProvider(
  context: BatchContext,
  delayMs: number,
  defer: (step: CleanupStep) => void,
): Promise<{ simulator: Mp005Simulator; provider: ProviderProxy }> {
  const simulator = await startMp005Simulator({
    clientId: context.manifest.identity.primary.clientId,
    tenantId: context.manifest.identity.tenantId,
    environment: context.manifest.identity.environment,
    keyId: context.manifest.identity.primary.keyId,
    issuer: context.manifest.identity.issuer,
    audience: context.manifest.identity.audience,
    publicKey: createPublicKey(context.manifest.identity.primary.publicKey),
    baseScope: 'platform.probe',
  })
  defer(() => simulator.close())
  const provider = await startProviderProxy(simulator.url, delayMs)
  defer(() => provider.close())
  return { simulator, provider }
}

async function claimWorkspace(workspace: string) {
  await mkdir(dirname(workspace), { recursive: true, mode: 0o700 })
  await mkdir(workspace, { mode: 0o700 })
  const created = await lstat(workspace, { bigint: true })
  return async () => {
    const current = await lstat(workspace, { bigint: true })
    if (
      !current.isDirectory() ||
      current.dev !== created.dev ||
      current.ino !== created.ino ||
      current.birthtimeNs !== created.birthtimeNs
    )
      throw new Error('测试工作区已替换，拒绝移除')
    await rm(workspace, { recursive: true })
  }
}

export async function prepareQaLoadSetup(
  repoRoot: string,
  options: QaLoadEnvironmentOptions = {},
): Promise<QaLoadSetup> {
  const runId = validateRunId(options.runId ?? newRunId())
  const runtimeRoot = defaultRuntimeRoot(repoRoot)
  const workspace = resolve(repoRoot, '.cache', 'qa-load', runId)
  const removeWorkspace = await claimWorkspace(workspace)
  const steps: CleanupStep[] = []
  const defer = (step: CleanupStep) => {
    steps.unshift(step)
  }
  const dispose = onceCleanup(async () => {
    await closeResources(steps)
    await removeWorkspace()
  })
  try {
    await prepareBatch({
      runId,
      workspace,
      repoRoot,
      runtimeRoot,
      target: 'local-synthetic',
      onComposeStarted: defer,
    })
    const context = await loadBatch(runId, workspace)
    const dirs = await createDirs(
      workspace,
      resolve(workspace, context.manifest.storageRoot),
      resolve(workspace, context.manifest.tmpDir),
    )
    const urls: QaLoadSetup['urls'] = {
      platformApi: `http://127.0.0.1:${context.state.ports.platformApi}`,
      platformWorker: `http://127.0.0.1:${context.state.ports.platformWorker}`,
      businessApi: `http://127.0.0.1:${context.state.ports.businessApi}`,
      gateway: '',
      provider: '',
    }
    const { simulator, provider } = await startSyntheticProvider(context, options.providerDelayMs ?? 0, defer)
    urls.provider = provider.url
    return {
      runId,
      repoRoot,
      runtimeRoot,
      workspace,
      context,
      dirs,
      urls,
      simulator,
      provider,
      defer,
      dispose,
    }
  } catch (error) {
    return failWithCleanup(error, [dispose])
  }
}
