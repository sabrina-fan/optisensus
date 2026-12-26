import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import {
  connectGeneratedClient,
  type ConnectedBusinessClient,
} from '../../../../infrastructure/database/src/index.mts'
import { seedLAsset } from '../../../../infrastructure/database/support/mp-005-assets.mts'
import { seedRemakeReference } from '../../../../infrastructure/database/support/remake-references.mts'
import {
  CANVAS_SOURCE_NODE,
  REMAKE_ASSET,
  REMAKE_OBJECT_VERSION,
  REMAKE_REFERENCE,
  REMAKE_SHA,
  REMAKE_VERSION,
  SOURCE_ASSET,
  SOURCE_SHA,
  SOURCE_VERSION,
  canvasDocumentOf,
  type CanvasView,
  type DepthJobView,
} from '../../../api/test/support/depth-http-fixture-data.mts'
import { seedLProfiles } from '../../../api/test/support/mp-005-l-fixtures.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import { root } from './identity-fixtures.mts'
import { startWebServices, type WebServices } from './identity-web-services.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
  type SessionAccount,
} from './permissions-web-api.mts'

const DEPTH_TIMEOUT_MS = 6000
export const IC016_EMAIL = 'web-ic-016-owner@example.test'
const IC016_VIEWER_EMAIL = 'web-ic-016-viewer@example.test'
export const IC016_EVIDENCE_DIR = resolve(root, '.scratch/delivery/evidence/ic-016')

export {
  CANVAS_SOURCE_NODE,
  REMAKE_ASSET,
  REMAKE_REFERENCE,
  REMAKE_SHA,
  REMAKE_VERSION,
  SOURCE_ASSET,
  SOURCE_SHA,
  SOURCE_VERSION,
}

export type { CanvasView, DepthJobView }

export type DepthRuntime = {
  readonly services: WebServices
  readonly workspaceId: string
  readonly projectId: string
  readonly namespace: string
  readonly owner: SessionAccount
  readonly viewer: SessionAccount
  readonly viewerEmail: string
  readonly assets: ConnectedBusinessClient
  readonly canvasDb: ConnectedBusinessClient
  close: () => Promise<void>
}

type OwnerSeed = {
  owner: SessionAccount
  workspaceId: string
  projectId: string
  namespace: string
}

type ViewerSeed = { viewer: SessionAccount; viewerEmail: string }
type DatabaseSeeds = { assets: ConnectedBusinessClient; canvasDb: ConnectedBusinessClient }

const REMAKE_PROBE = {
  assetVersionId: REMAKE_VERSION,
  sourceObjectVersion: REMAKE_OBJECT_VERSION,
  width: 1280,
  height: 720,
  codedWidth: 1280,
  codedHeight: 720,
  rotation: 0,
  firstPts: 0,
  durationPts: 90_000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
}

function workspaceBase(runtime: DepthRuntime): string {
  return `/v1/workbench/workspaces/${runtime.workspaceId}/workbenches/ic`
}

function depthJobsPath(runtime: DepthRuntime, suffix = ''): string {
  return `${workspaceBase(runtime)}/projects/${runtime.projectId}/depth-jobs${suffix}`
}

async function createOwnerSeed(apiBase: string): Promise<OwnerSeed> {
  const owner = await createSessionAccount(apiBase, IC016_EMAIL, '合成 IC-016 深度验收用户')
  const workspaceId = await createWorkspace(apiBase, IC016_EMAIL, 'IC-016 深度验收空间')
  const namespace = await grantEntitlement(apiBase, owner.cookie, workspaceId, 'ic')
  const project = await createProject(apiBase, owner.cookie, workspaceId, 'ic', 'IC-016 云深度项目')
  return { owner, workspaceId, projectId: project.id, namespace }
}

async function createViewerSeed(
  apiBase: string,
  owner: SessionAccount,
  workspaceId: string,
): Promise<ViewerSeed> {
  const viewer = await createSessionAccount(apiBase, IC016_VIEWER_EMAIL, 'IC-016 只读验收成员')
  const invitationId = await inviteMember(apiBase, owner.cookie, workspaceId, IC016_VIEWER_EMAIL, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitationId)
  return { viewer, viewerEmail: IC016_VIEWER_EMAIL }
}

async function connectDatabaseSeeds(services: WebServices, input: OwnerSeed): Promise<DatabaseSeeds> {
  const assets = await connectGeneratedClient('business', services.assetsDatabaseUrl)
  const canvasDb = await connectGeneratedClient('business', services.canvasDatabaseUrl)
  const base = {
    workspaceId: input.workspaceId,
    ownerNamespace: input.namespace,
    projectId: input.projectId,
  }
  await seedLAsset(assets, {
    ...base,
    assetId: SOURCE_ASSET,
    versionId: SOURCE_VERSION,
    digest: SOURCE_SHA,
    contentType: 'video/mp4',
  })
  await seedLAsset(assets, {
    ...base,
    assetId: REMAKE_ASSET,
    versionId: REMAKE_VERSION,
    digest: REMAKE_SHA,
    contentType: 'video/mp4',
  })
  await seedRemakeReference(canvasDb, {
    id: REMAKE_REFERENCE,
    ...base,
    assetId: REMAKE_ASSET,
    sourceVersionId: REMAKE_VERSION,
    sourceObjectVersion: REMAKE_OBJECT_VERSION,
    sha256: REMAKE_SHA,
    contentType: 'video/mp4',
    fileName: '合成参考片.mp4',
    probe: REMAKE_PROBE,
  })
  return { assets, canvasDb }
}

function restoreTimeout(previous: string | undefined): void {
  if (previous === undefined) {
    delete process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS
  } else {
    process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS = previous
  }
}

async function configureDepthBudgets(apiBase: string, { owner, workspaceId }: OwnerSeed): Promise<void> {
  const catalog = await permissionApiRequest(
    apiBase,
    `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/models/capabilities?purpose=vision.depth`,
    { cookie: owner.cookie },
  )
  assert.equal(catalog.status, 200)
  const profiles = catalog.body.profiles as { profileKey: string; modelId: string }[]
  for (const key of [
    'depth-track',
    'depth-track-async',
    'depth-async',
    'depth-nocancel',
    'depth-missing',
    'depth-track-seam-missing',
    'depth-unordered',
    'depth-bailian',
  ]) {
    const profile = profiles.find((item) => item.profileKey === key)
    assert.ok(profile, key)
    await configureWebModelBudget(apiBase, owner, {
      workspaceId,
      workbench: 'ic',
      model: profile.modelId,
      operation: 'vision.depth',
    })
  }
}

export async function setupDepthRuntime(): Promise<DepthRuntime> {
  const previousTimeout = process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS
  process.env.OPTISENSUS_DEPTH_JOB_TIMEOUT_MS = String(DEPTH_TIMEOUT_MS)
  let services: WebServices | undefined
  let assets: ConnectedBusinessClient | undefined
  let canvasDb: ConnectedBusinessClient | undefined
  try {
    services = await startWebServices()
    const owner = await createOwnerSeed(services.apiBase)
    const viewer = await createViewerSeed(services.apiBase, owner.owner, owner.workspaceId)
    seedLProfiles(services.modelSimulator, owner.namespace)
    await configureDepthBudgets(services.apiBase, owner)
    const db = await connectDatabaseSeeds(services, owner)
    assets = db.assets
    canvasDb = db.canvasDb
    return {
      services,
      workspaceId: owner.workspaceId,
      projectId: owner.projectId,
      namespace: owner.namespace,
      owner: owner.owner,
      viewer: viewer.viewer,
      viewerEmail: viewer.viewerEmail,
      assets,
      canvasDb,
      close: async () => {
        await assets?.$disconnect().catch(() => undefined)
        await canvasDb?.$disconnect().catch(() => undefined)
        await services?.close().catch(() => undefined)
        restoreTimeout(previousTimeout)
      },
    }
  } catch (error) {
    await assets?.$disconnect().catch(() => undefined)
    await canvasDb?.$disconnect().catch(() => undefined)
    await services?.close().catch(() => undefined)
    restoreTimeout(previousTimeout)
    throw error
  }
}

export async function createDepthCanvas(runtime: DepthRuntime, name: string): Promise<CanvasView> {
  const response = await permissionApiRequest(
    runtime.services.apiBase,
    `${workspaceBase(runtime)}/canvases`,
    {
      method: 'POST',
      cookie: runtime.owner.cookie,
      body: { name, document: canvasDocumentOf() },
    },
  )
  assert.equal(response.status, 201, response.text)
  const body = response.body as { status?: string; canvas?: CanvasView }
  assert.equal(body.status, 'ok')
  assert.ok(body.canvas)
  return body.canvas
}

export async function openDepthCanvas(runtime: DepthRuntime, canvasId: string): Promise<CanvasView> {
  const response = await permissionApiRequest(
    runtime.services.apiBase,
    `${workspaceBase(runtime)}/canvases/${encodeURIComponent(canvasId)}`,
    { cookie: runtime.owner.cookie },
  )
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status?: string; canvas?: CanvasView }
  assert.equal(body.status, 'ok')
  assert.ok(body.canvas)
  return body.canvas
}

export async function depthJobById(runtime: DepthRuntime, jobId: string): Promise<DepthJobView> {
  const response = await permissionApiRequest(
    runtime.services.apiBase,
    depthJobsPath(runtime, `/${encodeURIComponent(jobId)}`),
    { cookie: runtime.owner.cookie },
  )
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status?: string; job?: DepthJobView }
  assert.equal(body.status, 'ok')
  assert.ok(body.job)
  return body.job
}

export async function submitDepthApi(
  runtime: DepthRuntime,
  body: Record<string, unknown>,
): Promise<DepthJobView> {
  const response = await permissionApiRequest(runtime.services.apiBase, depthJobsPath(runtime), {
    method: 'POST',
    cookie: runtime.owner.cookie,
    body,
  })
  assert.equal(response.status, 202, response.text)
  const job = (response.body as { job?: DepthJobView }).job
  assert.ok(job)
  return job
}

export function canvasDepthSubmitBody(
  canvas: CanvasView,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    trigger: 'canvas',
    idempotencyKey: `idem-${randomUUID()}`,
    profileKey: 'depth-track',
    assetId: SOURCE_ASSET,
    versionId: SOURCE_VERSION,
    frameCount: 6,
    frameIntervalMs: 100,
    parameters: {},
    includeMotionTrack: true,
    segmentFrameLimit: 1000,
    segmentOverlapFrames: 0,
    cameraMotion: [],
    canvasId: canvas.id,
    sourceNodeId: 'video-src',
    expectedVersion: canvas.version,
    ...overrides,
  }
}

export async function canvasVersionMap(runtime: DepthRuntime): Promise<Record<string, number>> {
  const response = await permissionApiRequest(
    runtime.services.apiBase,
    `${workspaceBase(runtime)}/canvases`,
    {
      cookie: runtime.owner.cookie,
    },
  )
  assert.equal(response.status, 200, response.text)
  const canvases = (response.body as { canvases?: { id: string; version: number }[] }).canvases
  assert.ok(Array.isArray(canvases))
  return Object.fromEntries(canvases.map((item) => [item.id, item.version]))
}

export async function assertCanvasShape(
  runtime: DepthRuntime,
  canvasId: string,
  expected: { version: number; nodes: number; edges: number; media: number },
): Promise<CanvasView> {
  const canvas = await openDepthCanvas(runtime, canvasId)
  assert.equal(canvas.version, expected.version)
  assert.equal(canvas.document.nodes.length, expected.nodes)
  assert.equal(canvas.document.edges.length, expected.edges)
  assert.equal(canvas.document.media.length, expected.media)
  return canvas
}
