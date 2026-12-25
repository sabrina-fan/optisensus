import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset, type AssetVersionView, type AssetView } from './assets-http-flow.mts'
import { createApiClient, type ApiResponse, type RequestOptions } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  sessionSecret,
  type FlowContext,
} from './identity-http-fixtures.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type ActiveAccount,
} from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'

export type ScriptPairingTarget = { group: SyntheticGroup; project: ProjectIdentity }

export type UploadedVideo = {
  asset: AssetView
  version: AssetVersionView
  bytes: Buffer
  sha256: string
}

export type PairingCandidateView = { scriptId: string; fileName: string; stem: string; format: string }

export type PairingDecisionView = {
  status: string
  scriptId: string | null
  reason: string
  candidates: PairingCandidateView[]
}

export type DraftView = {
  videoId: string
  status: string
  transcriptionId: string | null
  revision: number
  model: { purpose: string; profileKey: string; parameters: Record<string, unknown> }
  error: { code: string; message: string; retryable: boolean } | null
  original: {
    schemaVersion: string
    text: string
    reviewRequired: boolean
    reviewReasons: string[]
    sentences: {
      index: number
      text: string
      beginMs: number | null
      endMs: number | null
      timingGap: boolean
      reviewRequired: boolean
      reviewReasons: string[]
      words: {
        index: number
        text: string
        beginMs: number | null
        endMs: number | null
        timingGap: boolean
        timingReason: string | null
        confidence: number | null
        reviewRequired: boolean
        reviewReasons: string[]
      }[]
    }[]
  } | null
  corrected: {
    revision: number
    sentences: { index: number; text: string }[]
    updatedByUserId: string
  } | null
  reviewRequired: boolean
  reviewReasons: string[]
}

export type PairingVideoView = {
  videoId: string
  fileName: string
  stem: string
  assetId: string
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
  choice: string
  scriptId: string | null
  manuscript: string | null
  pairing: PairingDecisionView
  draft: DraftView | null
}

export type ScriptView = {
  scriptId: string
  fileName: string
  stem: string
  format: string
  content: string
  sha256: string
  byteSize: number
}

export type BoardView = {
  videos: PairingVideoView[]
  scripts: ScriptView[]
  unmatchedScripts: { scriptId: string; fileName: string }[]
}

export type ScriptPairingHarness = {
  readonly env: ApiHttpTestEnvironment
  readonly simulator: Mp005Simulator
  readonly context: FlowContext
  readonly base: string
  newTarget(label: string, workbench?: 'ic' | 'cy'): Promise<ScriptPairingTarget>
  addViewer(target: ScriptPairingTarget): Promise<ActiveAccount>
  request(path: string, options?: RequestOptions): Promise<ApiResponse>
  close(): Promise<void>
}

function contextOf(env: ApiHttpTestEnvironment): FlowContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export async function startScriptPairingHarness(): Promise<ScriptPairingHarness> {
  const env = await startApiHttpTestEnvironment({
    batch: 'scriptpairing',
    label: '原片配稿 API',
    readGrantTtlSeconds: 600,
    models: true,
  })
  const simulator = env.modelsSimulator
  assert.ok(simulator, '语音模拟服务应已启动')
  const context = contextOf(env)
  return {
    env,
    simulator,
    context,
    base: env.base,
    async newTarget(label, workbench = 'cy') {
      const group = await createSyntheticGroup(context, label, workbench)
      const project = await createNamedProject(context, group, `原片配稿 ${label}`)
      return { group, project }
    },
    async addViewer(target) {
      const email = `pairing-viewer-${randomUUID().slice(0, 8)}@example.test`
      const account = await createActiveAccount(context, email, '配稿只读成员')
      const invitationId = await inviteMember(
        context,
        target.group.account.cookie,
        target.group.workspaceId,
        email,
        'viewer',
      )
      await acceptInvitation(context, account.cookie, invitationId)
      return account
    },
    request: (path, options) => context.client.request(path, options),
    close: () => env.stop(),
  }
}

export function pairingPath(target: ScriptPairingTarget, suffix = ''): string {
  const { workspaceId, workbench } = target.group
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/${workbench}/projects/${target.project.id}/script-pairings${suffix}`
}

export function pairingRequest(
  harness: ScriptPairingHarness,
  target: ScriptPairingTarget,
  suffix: string,
  options: RequestOptions = {},
): Promise<ApiResponse> {
  return harness.request(pairingPath(target, suffix), {
    cookie: target.group.account.cookie,
    ...options,
  })
}

export function syntheticVideoBytes(seed: number, length = 64): Buffer {
  const bytes = Buffer.alloc(length, (seed + 17) % 251)
  Buffer.from('ftypmp42', 'ascii').copy(bytes, 4)
  bytes.writeUInt32BE(seed >>> 0, 12)
  return bytes
}

export async function uploadSyntheticVideo(
  harness: ScriptPairingHarness,
  target: ScriptPairingTarget,
  fileName: string,
  seed = 1,
): Promise<UploadedVideo> {
  const bytes = syntheticVideoBytes(seed)
  const uploaded = await uploadNewAsset(harness.context, target.group, target.project, {
    fileName,
    contentType: 'video/mp4',
    bytes,
    name: `合成原片 ${fileName}`,
    category: 'video',
    purpose: 'source',
  })
  return { asset: uploaded.asset, version: uploaded.version, bytes, sha256: uploaded.sha256 }
}

export async function addVideo(
  harness: ScriptPairingHarness,
  target: ScriptPairingTarget,
  fileName: string,
  seed = 1,
): Promise<{ response: ApiResponse; uploaded: UploadedVideo }> {
  const uploaded = await uploadSyntheticVideo(harness, target, fileName, seed)
  const response = await pairingRequest(harness, target, '/videos', {
    method: 'POST',
    body: { assetId: uploaded.asset.id, versionId: uploaded.version.versionId, fileName },
  })
  return { response, uploaded }
}

export function addScript(
  harness: ScriptPairingHarness,
  target: ScriptPairingTarget,
  fileName: string,
  content = `合成文案 ${fileName}`,
): Promise<ApiResponse> {
  return pairingRequest(harness, target, '/scripts', {
    method: 'POST',
    body: { fileName, content },
  })
}

export function boardOf(response: ApiResponse, status = 200): BoardView {
  assert.equal(response.status, status, response.text)
  const body = response.body as { status?: string; board?: BoardView }
  assert.equal(body.status, 'ok')
  assert.ok(body.board, '响应应包含 board')
  return body.board
}

export async function boardNow(
  harness: ScriptPairingHarness,
  target: ScriptPairingTarget,
): Promise<BoardView> {
  return boardOf(await pairingRequest(harness, target, ''))
}

export function videoOf(board: BoardView, fileName: string): PairingVideoView {
  const found = board.videos.find((item) => item.fileName === fileName)
  assert.ok(found, `缺少原片 ${fileName}`)
  return found
}

export function scriptOf(board: BoardView, fileName: string): ScriptView {
  const found = board.scripts.find((item) => item.fileName === fileName)
  assert.ok(found, `缺少文案 ${fileName}`)
  return found
}

export function unmatchedNames(board: BoardView): string[] {
  return board.unmatchedScripts.map((item) => item.fileName)
}

export function assertPairingError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code)
  assert.equal(typeof body.message, 'string')
  assert.ok(String(body.message).length > 0)
}

export function transcribeBody(
  profileKey = 'speech-synth-basic',
  parameters: Record<string, unknown> = { language: 'zh', punctuation: true },
): Record<string, unknown> {
  return {
    model: { purpose: 'speech.transcribe', profileKey, parameters },
  }
}
