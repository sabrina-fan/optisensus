import assert from 'node:assert/strict'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import type { ApiResponse } from './identity-http-client.mts'
import { seedLProfiles } from './mp-005-l-fixtures.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { startModelHarness, type ModelHarness, type ModelScenario } from './mp-005-harness.mts'
import type { ProjectIdentity } from './projects-http-flow.mts'
import {
  CANVAS_BASE,
  CANVAS_SOURCE_NODE,
  REMAKE_ASSET,
  REMAKE_REFERENCE,
  REMAKE_VERSION,
  SOURCE_ASSET,
  SOURCE_VERSION,
  canvasDocumentOf,
  canvasOf,
  seedDepthData,
  type CanvasView,
  type DepthJobView,
} from './depth-http-fixture-data.mts'

export * from './depth-http-fixture-data.mts'

export type DepthHttpFixture = {
  readonly harness: ModelHarness
  readonly platform: AssetsPlatformStub
  readonly adminUrl: string
  readonly sc: ModelScenario
  readonly cySc: ModelScenario
  readonly cyProject: ProjectIdentity
  readonly otherSc: ModelScenario
  readonly ns: string
  readonly projectA: ProjectIdentity
  readonly projectB: ProjectIdentity
  readonly otherProject: ProjectIdentity
  readonly assets: ConnectedBusinessClient
  readonly canvasDb: ConnectedBusinessClient
  canvasRequestBody(overrides?: Record<string, unknown>): Record<string, unknown>
  createCanvas(name?: string): Promise<CanvasView>
  openCanvas(canvasId: string): Promise<CanvasView>
  saveCanvas(canvasId: string, expectedVersion: number, document: unknown): Promise<CanvasView>
  renameCanvas(canvasId: string, expectedVersion: number, name: string): Promise<CanvasView>
  deleteCanvas(canvasId: string, expectedVersion: number): Promise<void>
  canvasJob(canvas: CanvasView, overrides?: Record<string, unknown>): Record<string, unknown>
  remakeJob(overrides?: Record<string, unknown>): Record<string, unknown>
  submit(
    projectId: string,
    body: unknown,
    options?: { cookie?: string; workbench?: string },
  ): Promise<ApiResponse>
  getJob(projectId: string, jobId: string, options?: { cookie?: string }): Promise<ApiResponse>
  listJobs(projectId: string, options?: { cookie?: string }): Promise<ApiResponse>
  reconcile(
    projectId: string,
    jobId: string,
    options?: { cookie?: string; workbench?: string },
  ): Promise<ApiResponse>
  cancel(projectId: string, jobId: string, options?: { cookie?: string }): Promise<ApiResponse>
  downloadVideo(projectId: string, jobId: string, options?: { cookie?: string }): Promise<ApiResponse>
  close(): Promise<void>
}

type FixtureInput = {
  platform: AssetsPlatformStub
  adminUrl: string
  sc: ModelScenario
  cySc: ModelScenario
  cyProject: ProjectIdentity
  otherSc: ModelScenario
  ns: string
  projectA: ProjectIdentity
  projectB: ProjectIdentity
  otherProject: ProjectIdentity
  assets: ConnectedBusinessClient
  canvasDb: ConnectedBusinessClient
}

type DepthCallOptions = {
  method?: string
  body?: unknown
  headers?: Record<string, string>
  cookie?: string
  workbench?: string
}
type DepthCall = (projectId: string, suffix: string, options: DepthCallOptions) => Promise<ApiResponse>
type CanvasMethods = Pick<
  DepthHttpFixture,
  'canvasRequestBody' | 'createCanvas' | 'openCanvas' | 'saveCanvas' | 'renameCanvas' | 'deleteCanvas'
>
type JobPayloads = Pick<DepthHttpFixture, 'canvasJob' | 'remakeJob'>
type JobRoutes = Pick<
  DepthHttpFixture,
  'submit' | 'getJob' | 'listJobs' | 'reconcile' | 'cancel' | 'downloadVideo'
>

function makeCall(harness: ModelHarness, workspaceId: string, cookie: string): DepthCall {
  return (projectId, suffix, options) => {
    const workbench = options.workbench ?? 'ic'
    const base = `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects/${projectId}`
    return harness.request(`${base}/depth-jobs${suffix}`, {
      method: options.method ?? 'GET',
      ...(options.body === undefined ? {} : { body: options.body }),
      ...(options.headers === undefined ? {} : { headers: options.headers }),
      cookie: options.cookie ?? cookie,
    })
  }
}

function canvasMethods(harness: ModelHarness, sc: ModelScenario, cookie: string): CanvasMethods {
  const base = CANVAS_BASE(sc)
  return {
    canvasRequestBody(overrides = {}) {
      return { name: '合成深度画布', document: canvasDocumentOf(overrides), ...overrides }
    },
    async createCanvas(name = `深度画布-${Math.random().toString(36).slice(2, 8)}`) {
      const response = await harness.request(base, {
        method: 'POST',
        cookie,
        body: { name, document: canvasDocumentOf() },
      })
      return canvasOf(response, 201)
    },
    async openCanvas(canvasId: string) {
      const response = await harness.request(`${base}/${canvasId}`, { cookie })
      return canvasOf(response, 200)
    },
    async saveCanvas(canvasId, expectedVersion, document) {
      const response = await harness.request(`${base}/${canvasId}/document`, {
        method: 'PUT',
        cookie,
        body: { expectedVersion, document },
      })
      return canvasOf(response, 200)
    },
    async renameCanvas(canvasId, expectedVersion, name) {
      const response = await harness.request(`${base}/${canvasId}`, {
        method: 'PATCH',
        cookie,
        body: { expectedVersion, name },
      })
      return canvasOf(response, 200)
    },
    async deleteCanvas(canvasId, expectedVersion) {
      const response = await harness.request(`${base}/${canvasId}`, {
        method: 'DELETE',
        cookie,
        body: { expectedVersion },
      })
      assert.ok(response.status === 200 || response.status === 204, response.text)
    },
  }
}

function jobPayloads(): JobPayloads {
  return {
    canvasJob(canvas: CanvasView, overrides = {}) {
      return {
        trigger: 'canvas',
        idempotencyKey: `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        profileKey: 'depth-track',
        assetId: SOURCE_ASSET,
        versionId: SOURCE_VERSION,
        frameCount: 6,
        frameIntervalMs: 100,
        canvasId: canvas.id,
        sourceNodeId: CANVAS_SOURCE_NODE,
        expectedVersion: canvas.version,
        ...overrides,
      }
    },
    remakeJob(overrides = {}) {
      return {
        trigger: 'remake',
        idempotencyKey: `idem-remake-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        profileKey: 'depth-track-async',
        assetId: REMAKE_ASSET,
        versionId: REMAKE_VERSION,
        frameCount: 5,
        frameIntervalMs: 120,
        referenceId: REMAKE_REFERENCE,
        ...overrides,
      }
    },
  }
}

function jobRoutes(call: DepthCall): JobRoutes {
  return {
    submit(projectId, body, options = {}) {
      return call(projectId, '', {
        method: 'POST',
        body,
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
        ...(options.workbench === undefined ? {} : { workbench: options.workbench }),
      })
    },
    getJob(projectId, jobId, options = {}) {
      return call(projectId, `/${jobId}`, {
        method: 'GET',
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      })
    },
    listJobs(projectId, options = {}) {
      return call(projectId, '', {
        method: 'GET',
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      })
    },
    reconcile(projectId, jobId, options = {}) {
      return call(projectId, `/${jobId}/reconcile`, {
        method: 'POST',
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
        ...(options.workbench === undefined ? {} : { workbench: options.workbench }),
      })
    },
    cancel(projectId, jobId, options = {}) {
      return call(projectId, `/${jobId}/cancel`, {
        method: 'POST',
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      })
    },
    downloadVideo(projectId, jobId, options = {}) {
      return call(projectId, `/${jobId}/video`, {
        method: 'GET',
        headers: { Accept: 'video/x-msvideo' },
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      })
    },
  }
}

function buildFixture(harness: ModelHarness, input: FixtureInput): DepthHttpFixture {
  const { sc, ns, projectA, assets } = input
  const cookie = sc.group.account.cookie
  const call = makeCall(harness, sc.group.workspaceId, cookie)
  return {
    harness,
    platform: input.platform,
    adminUrl: input.adminUrl,
    sc,
    cySc: input.cySc,
    cyProject: input.cyProject,
    otherSc: input.otherSc,
    ns,
    projectA,
    projectB: input.projectB,
    otherProject: input.otherProject,
    assets,
    canvasDb: input.canvasDb,
    ...canvasMethods(harness, sc, cookie),
    ...jobPayloads(),
    ...jobRoutes(call),
    async close() {
      await harness.close()
    },
  }
}

export function jobOf(response: ApiResponse, status: number): DepthJobView {
  assert.equal(response.status, status, response.text)
  const body = response.body as { status: string; job: DepthJobView; replayed?: boolean }
  assert.equal(body.status, 'ok')
  assert.ok(body.job)
  return body.job
}

export function jobsOf(response: ApiResponse): DepthJobView[] {
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status: string; jobs: DepthJobView[] }
  assert.equal(body.status, 'ok')
  assert.ok(Array.isArray(body.jobs))
  return body.jobs
}

export function replayedOf(response: ApiResponse, status: number): boolean {
  assert.equal(response.status, status, response.text)
  const body = response.body as { replayed?: boolean }
  return body.replayed === true
}

export async function startDepthHttpFixture(): Promise<DepthHttpFixture> {
  const harness = await startModelHarness({ platform: true })
  const platform = harness.platform
  if (platform === undefined) throw new Error('深度测试夹具未启动平台模拟器')
  let assets: ConnectedBusinessClient | undefined
  let canvasDb: ConnectedBusinessClient | undefined
  try {
    const sc = await harness.newScenario('ic')
    const otherSc = await harness.newScenario('cy')
    const cySc = await harness.newScenario('cy')
    seedLProfiles(harness.simulator, sc.group.namespace)
    assets = await connectGeneratedClient(
      'business',
      harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!,
    )
    canvasDb = await connectGeneratedClient(
      'business',
      harness.space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!,
    )
    const projectA = await harness.createProject(sc, '深度画布项目甲')
    const projectB = await harness.createProject(sc, '深度画布项目乙')
    const otherProject = await harness.createProject(otherSc, '深度外部项目')
    const cyProject = await harness.createProject(cySc, '深度 CY 项目')
    await seedDepthData({ sc, projectId: projectA.id, assets, canvasDb })
    const fixture = buildFixture(harness, {
      platform,
      adminUrl: harness.adminUrl,
      sc,
      cySc,
      cyProject,
      otherSc,
      ns: sc.group.namespace,
      projectA,
      projectB,
      otherProject,
      assets,
      canvasDb,
    })
    return {
      ...fixture,
      async close() {
        await assets?.$disconnect().catch(() => undefined)
        await canvasDb?.$disconnect().catch(() => undefined)
        await harness.close()
      },
    }
  } catch (error) {
    await assets?.$disconnect().catch(() => undefined)
    await canvasDb?.$disconnect().catch(() => undefined)
    await harness.close()
    throw error
  }
}
