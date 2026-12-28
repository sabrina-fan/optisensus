import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import type { ApiResponse, RequestOptions } from './identity-http-client.mts'
import { createApiClient } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import { frameStudioApiEnv, frameStudioWorkerEnv, type FrameStudioEnvInput } from './frame-studio-env.mts'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  type PermissionContext,
} from './permissions-http-flow.mts'
import { createSyntheticGroup, type ProjectIdentity } from './projects-http-flow.mts'
import {
  completeAssetUpload,
  createGroupProject,
  startAssetUpload,
  uploadAllParts,
  type AssetReferenceView,
  type AssetVersionView,
  type UploadTicket,
} from './assets-http-flow.mts'
import { generateSyntheticClip, type SyntheticClip } from './frame-studio-ffmpeg.mts'
import { startFrameStudioPlatform, type FrameStudioPlatform } from './frame-studio-platform.mts'
import type { TaskScenario } from './tasks-http-harness.mts'
import { startWorkerProcess, type WorkerProcess } from './worker-process.mts'
import { closeResources, failWithCleanup } from './startup-cleanup.mts'

export type StudioScenario = TaskScenario
export type StudioWorkbench = 'ic' | 'cy' | 'jm'
export type MultiStudioScenario = Record<StudioWorkbench, StudioScenario>

export type UploadedVideo = {
  readonly ticket: UploadTicket
  readonly assetId: string
  readonly version: AssetVersionView
  readonly reference: AssetReferenceView
  readonly bytes: Buffer
  readonly sha256: string
  readonly byteSize: number
}

export type FrameStudioHarness = {
  readonly base: string
  readonly platform: FrameStudioPlatform
  readonly clip: SyntheticClip
  readonly space: TestSpace
  scenario(label?: string): Promise<StudioScenario>
  scenarioWith(label: string, workbench: StudioWorkbench, projectName: string): Promise<StudioScenario>
  multiScenario(label: string, projectName: string): Promise<MultiStudioScenario>
  jobPath(sc: StudioScenario): string
  uploadSource(
    sc: StudioScenario,
    clip?: SyntheticClip,
    overrides?: { fileName?: string; contentType?: string; assetName?: string },
  ): Promise<UploadedVideo>
  uploadSourceBytes(
    sc: StudioScenario,
    bytes: Buffer,
    input: { fileName: string; contentType: string; assetName?: string },
  ): Promise<UploadedVideo>
  registerBytes(versionId: string, bytes: Buffer): Promise<string>
  rawGet(
    sc: StudioScenario,
    path: string,
    headers?: Record<string, string>,
    cookie?: string,
  ): Promise<{
    status: number
    bytes: Buffer
    headers: Headers
    contentType: string
  }>
  usage(
    sc: StudioScenario,
    method: 'GET' | 'PUT' | 'POST',
    suffix: string,
    body?: unknown,
  ): Promise<ApiResponse>
  output(): string
  request(path: string, options?: RequestOptions): Promise<ApiResponse>
  startWorker(options?: {
    env?: Readonly<Record<string, string>>
    readyTimeoutMs?: number
  }): Promise<WorkerProcess>
  stopWorker(worker?: WorkerProcess): Promise<void>
  close(): Promise<void>
}

type HarnessContext = {
  readonly platform: FrameStudioPlatform
  readonly clip: SyntheticClip
  readonly container: TestPostgres
  readonly space: TestSpace
  readonly extraEnv: Readonly<Record<string, string>>
  running: RunningProcess | undefined
  base: string
  readonly scenarios: Map<string, StudioScenario>
  readonly workers: WorkerProcess[]
}

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')
let ctx: HarnessContext

function permissionContext(): PermissionContext {
  return {
    client: createApiClient(ctx.base),
    authUrl: ctx.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: ctx.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => ctx.running?.output() ?? '',
    adminToken,
    sessionSecret,
    privatePem,
  }
}

function envInput(): FrameStudioEnvInput {
  return {
    runtimeEnv: ctx.space.runtimeEnv,
    platformUrl: ctx.platform.url,
    extraEnv: ctx.extraEnv,
  }
}

async function startApi(): Promise<void> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({ ...process.env, ...frameStudioApiEnv(envInput(), port) }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: 'FRAME-03 API',
  })
  ctx.running = started.running
  ctx.base = `http://127.0.0.1:${started.port}`
}

function jobPathOf(sc: StudioScenario): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/frame-jobs`
}

async function uploadWith(
  sc: StudioScenario,
  bytes: Buffer,
  input: { fileName: string; contentType: string; assetName?: string },
): Promise<UploadedVideo> {
  const context = permissionContext()
  const { ticket } = await startAssetUpload(context, sc.group, sc.project, {
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: bytes.length,
  })
  await uploadAllParts(ticket, bytes, input.contentType)
  const { createHash } = await import('node:crypto')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const response = await completeAssetUpload(context, sc.group, sc.project, {
    uploadId: ticket.uploadId,
    body: {
      sha256,
      name: input.assetName ?? `${input.fileName} 素材`,
      category: 'video',
      purpose: 'source',
    },
  })
  const body = response.body as {
    asset: { id: string }
    version: AssetVersionView
    reference: AssetReferenceView
  }
  return {
    ticket,
    assetId: body.asset.id,
    version: body.version,
    reference: body.reference,
    bytes,
    sha256,
    byteSize: bytes.length,
  }
}

async function registerBytes(versionId: string, bytes: Buffer): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'frame-studio-bad-'))
  const path = join(dir, `${versionId}.bin`)
  await writeFile(path, bytes)
  ctx.platform.registerSource(versionId, path)
  return path
}

async function cachedScenario(
  scenarios: Map<string, StudioScenario>,
  key: string,
  create: () => Promise<StudioScenario>,
): Promise<StudioScenario> {
  const existing = scenarios.get(key)
  if (existing !== undefined) return existing
  const created = await create()
  scenarios.set(key, created)
  return created
}

function scenarioCreator(scenarios: Map<string, StudioScenario>) {
  const scenario: FrameStudioHarness['scenario'] = (label = 'studio') =>
    cachedScenario(scenarios, label, async () => {
      const context = permissionContext()
      const group = await createSyntheticGroup(context, `frame03-${label}`, 'cy')
      const project: ProjectIdentity = await createGroupProject(context, group, `取帧工作室-${label}`)
      return { group, project }
    })
  const scenarioWith: FrameStudioHarness['scenarioWith'] = (label, workbench, projectName) =>
    cachedScenario(scenarios, `${workbench}:${label}`, async () => {
      const context = permissionContext()
      const group = await createSyntheticGroup(context, `frame03-${label}`, workbench)
      const project: ProjectIdentity = await createGroupProject(context, group, projectName)
      return { group, project }
    })
  const multiScenario: FrameStudioHarness['multiScenario'] = (label, projectName) =>
    multiScenarioCreator(scenarios, label, projectName)
  return { scenario, scenarioWith, multiScenario }
}

async function multiScenarioCreator(
  scenarios: Map<string, StudioScenario>,
  label: string,
  projectName: string,
): Promise<MultiStudioScenario> {
  const existingIc = scenarios.get(`multi:${label}:ic`)
  const existingCy = scenarios.get(`multi:${label}:cy`)
  const existingJm = scenarios.get(`multi:${label}:jm`)
  if (existingIc !== undefined && existingCy !== undefined && existingJm !== undefined) {
    return { ic: existingIc, cy: existingCy, jm: existingJm }
  }
  const context = permissionContext()
  const account = await createActiveAccount(
    context,
    `qa-multi-${label}@example.test`,
    `合成多工作台账号 ${label}`,
  )
  const workspaceId = await createWorkspace(context, `多工作台空间 ${label}`, account.email)
  const result = {} as MultiStudioScenario
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const key = `multi:${label}:${workbench}`
    result[workbench] = await cachedScenario(scenarios, key, async () => {
      const namespace = await grantEntitlement(context, account.cookie, workspaceId, workbench)
      const group = { account, workspaceId, namespace, workbench }
      const project: ProjectIdentity = await createGroupProject(context, group, projectName)
      return { group, project }
    })
  }
  return result
}

async function harnessUploadSource(
  sc: StudioScenario,
  sourceClip: SyntheticClip = ctx.clip,
  overrides: { fileName?: string; contentType?: string; assetName?: string } = {},
): Promise<UploadedVideo> {
  const bytes = await readFile(sourceClip.path)
  const uploaded = await uploadWith(sc, bytes, {
    fileName: overrides.fileName ?? 'frame-studio-synthetic-1920x1080.mp4',
    contentType: overrides.contentType ?? 'video/mp4',
    ...(overrides.assetName === undefined ? {} : { assetName: overrides.assetName }),
  })
  ctx.platform.registerSource(uploaded.version.versionId, sourceClip.path)
  return uploaded
}

async function harnessRawGet(
  sc: StudioScenario,
  path: string,
  headers: Record<string, string> = {},
  cookie: string = sc.group.account.cookie,
) {
  const response = await fetch(`${ctx.base}${path}`, {
    headers: { ...(cookie.length === 0 ? {} : { Cookie: cookie }), ...headers },
  })
  const bytes = Buffer.from(await response.arrayBuffer())
  return {
    status: response.status,
    bytes,
    headers: response.headers,
    contentType: response.headers.get('content-type') ?? '',
  }
}

function harnessUsage(
  sc: StudioScenario,
  method: 'GET' | 'PUT' | 'POST',
  suffix: string,
  body?: unknown,
): Promise<ApiResponse> {
  const path = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/usage${suffix}`
  return createApiClient(ctx.base).request(path, {
    method,
    cookie: sc.group.account.cookie,
    ...(body === undefined ? {} : { body }),
  })
}

async function startStudioWorker(
  options: { env?: Readonly<Record<string, string>>; readyTimeoutMs?: number } = {},
): Promise<WorkerProcess> {
  const worker = await startWorkerProcess({
    env: frameStudioWorkerEnv(envInput(), options.env),
    ...(options.readyTimeoutMs === undefined ? {} : { readyTimeoutMs: options.readyTimeoutMs }),
  })
  ctx.workers.push(worker)
  return worker
}

async function stopStudioWorker(worker?: WorkerProcess): Promise<void> {
  const target = worker ?? ctx.workers.at(-1)
  if (target === undefined) return
  const index = ctx.workers.indexOf(target)
  if (index >= 0) ctx.workers.splice(index, 1)
  await target.stop().catch(() => undefined)
}

async function closeStudioHarness(): Promise<void> {
  const workers = [...ctx.workers].reverse()
  ctx.workers.length = 0
  await closeResources([
    ...workers.map((worker) => () => worker.stop({ timeoutMs: 8000 }).then(() => undefined)),
    () => ctx.running?.stop(),
    () => ctx.container.stop(),
    () => ctx.platform.close(),
    () => ctx.clip.cleanup(),
  ])
}

function createHarness(
  platform: FrameStudioPlatform,
  clip: SyntheticClip,
  space: TestSpace,
): FrameStudioHarness {
  const scenarios = new Map<string, StudioScenario>()
  return {
    get base() {
      return ctx.base
    },
    platform,
    clip,
    space,
    ...scenarioCreator(scenarios),
    jobPath: jobPathOf,
    uploadSource: harnessUploadSource,
    uploadSourceBytes: (sc, bytes, input) => uploadWith(sc, bytes, input),
    registerBytes,
    rawGet: harnessRawGet,
    usage: harnessUsage,
    output: () => ctx.running?.output() ?? '',
    request: (path, options) => createApiClient(ctx.base).request(path, options),
    startWorker: startStudioWorker,
    stopWorker: stopStudioWorker,
    close: closeStudioHarness,
  }
}

export async function startFrameStudioHarness(
  options: { extraEnv?: Readonly<Record<string, string>>; partSizeBytes?: number } = {},
): Promise<FrameStudioHarness> {
  let platform: FrameStudioPlatform | undefined
  let clip: SyntheticClip | undefined
  let container: TestPostgres | undefined
  try {
    platform = await startFrameStudioPlatform(
      options.partSizeBytes === undefined ? {} : { partSizeBytes: options.partSizeBytes },
    )
    clip = await generateSyntheticClip()
    container = await startTestPostgres()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('studio'),
    })
    ctx = {
      platform,
      clip,
      container,
      space,
      extraEnv: options.extraEnv ?? {},
      running: undefined,
      base: '',
      scenarios: new Map(),
      workers: [],
    }
    await startApi()
    return createHarness(platform, clip, space)
  } catch (error) {
    return failWithCleanup(error, [
      () => ctx?.running?.stop(),
      () => container?.stop(),
      () => platform?.close(),
      () => clip?.cleanup(),
    ])
  }
}
