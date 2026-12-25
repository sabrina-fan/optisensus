import type { TestSpace } from '@optisensus/database'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { UploadedAsset } from './assets-http-flow.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp003Simulator } from './mp-003-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import type { WorkerProcess } from './worker-process.mts'

type RemakeProbe = {
  assetVersionId: string
  sourceObjectVersion: string
  width: number
  height: number
  codedWidth: number
  codedHeight: number
  rotation: number
  firstPts: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
  frameRateNumerator: number
  frameRateDenominator: number
  endConfirmed: boolean
  endReason?: string
  hasAudio: boolean
  videoCodec: string
  audioCodec?: string
  formatName: string
}

export type RemakeReferenceView = {
  id: string
  assetId: string
  sourceVersionId: string
  sourceObjectVersion: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  durationSeconds: string | null
  probe: RemakeProbe
  createdAt: string
}

type RemakeFrameBasis = {
  sourceVersionId: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceByteSize: number
  sourceWidth: number
  sourceHeight: number
  requestedSeconds: string
  pointSeconds: string
  durationSeconds: string
  frameDurationSeconds: string
  selection: {
    strategy: 'timestamp'
    point: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  }
  actual: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
  actualSeconds: string
  output: {
    contentType: string
    sha256: string
    byteSize: number
    objectVersion: string
    width: number
    height: number
  }
}

export type RemakeFrameView = {
  id: string
  referenceId: string
  requestKey: string
  status: 'pending' | 'ready' | 'rejected'
  requestedSeconds: string
  pointSeconds: string | null
  durationSeconds: string | null
  selection: unknown
  taskId: string
  intentKey: string
  taskStatus: string
  executionId: string | null
  usageId: string | null
  error: { code: string; message: string; reason?: string } | null
  basis: RemakeFrameBasis | null
  createdAt: string
  updatedAt: string
  verifiedAt: string | null
}

export type RemakeScenario = {
  readonly group: SyntheticGroup
  readonly project: ProjectIdentity
}

export type RemakeRequestOptions = {
  method?: string
  body?: unknown
  cookie?: string
  workbench?: 'ic' | 'cy' | 'jm'
  projectId?: string
}

export type RemakeHarness = {
  readonly base: string
  readonly simulator: Mp003Simulator
  readonly platform: AssetsPlatformStub
  readonly space: TestSpace
  context(): PermissionContext
  scenario(label?: string, workbench?: 'ic' | 'cy' | 'jm'): Promise<RemakeScenario>
  uploadVideo(
    sc: RemakeScenario,
    input?: {
      fileName?: string
      contentType?: string
      name?: string
      bytes?: Buffer
      seed?: number
      assetId?: string
    },
  ): Promise<UploadedAsset>
  replaceCurrentVersion(sc: RemakeScenario, assetId: string, candidateSha256: string): Promise<ApiResponse>
  request(sc: RemakeScenario, suffix: string, options?: RemakeRequestOptions): Promise<ApiResponse>
  importReference(sc: RemakeScenario, body: unknown, options?: RemakeRequestOptions): Promise<ApiResponse>
  listReferences(sc: RemakeScenario, options?: RemakeRequestOptions): Promise<ApiResponse>
  getReference(sc: RemakeScenario, referenceId: string, options?: RemakeRequestOptions): Promise<ApiResponse>
  createFrame(
    sc: RemakeScenario,
    referenceId: string,
    body: unknown,
    options?: RemakeRequestOptions,
  ): Promise<ApiResponse>
  listFrames(sc: RemakeScenario, referenceId: string, options?: RemakeRequestOptions): Promise<ApiResponse>
  getFrame(
    sc: RemakeScenario,
    referenceId: string,
    frameId: string,
    options?: RemakeRequestOptions,
  ): Promise<ApiResponse>
  reconcileFrame(
    sc: RemakeScenario,
    referenceId: string,
    frameId: string,
    options?: RemakeRequestOptions,
  ): Promise<ApiResponse>
  output(): string
  startWorker(options?: {
    env?: Readonly<Record<string, string>>
    readyTimeoutMs?: number
  }): Promise<WorkerProcess>
  stopWorker(worker?: WorkerProcess): Promise<void>
  restart(): Promise<void>
  close(): Promise<void>
}
