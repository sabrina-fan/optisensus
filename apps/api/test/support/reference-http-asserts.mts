import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { bodyOf, errorCodeOf, referenceRequest, type ReferenceScenario } from './reference-http-flow.mts'

export type FrameView = {
  index: number
  fraction: number
  requestedSeconds: string
  pointSeconds: string
  actualSeconds: string
  versionId: string
  fileName: string
  output: {
    sha256: string
    byteSize: number
    contentType: string
    width: number
    height: number
  }
  playback: { url: string; method: string; purpose: string; versionId: string; expiresAt: string }
}

export type AnalysisView = {
  analysisId: string
  source: { assetId: string; versionId: string; durationSeconds: string; fileName: string }
  interval: { startSeconds: number; endSeconds: number }
  frameCount: number
  frames: FrameView[]
  matchesCurrentSource: boolean
}

export type ProposalContent = {
  title: string
  summary: string
  layoutKey: string
  palette: string[]
  typography: string
  motionNotes: string[]
  citations: { frameIndex: number; note: string }[]
}

export type ProposalView = {
  proposalId: string
  kind: string
  analysisId: string | null
  profileKey: string | null
  source: { kind: string; source?: { assetId: string; versionId: string }; frames?: FrameView[] }
  invocation: Record<string, unknown>
  content: ProposalContent
  originalContent: ProposalContent
  history: { revision: number; content: ProposalContent; editedByUserId: string; editedAt: string }[]
  revision: number
  matchesCurrentSource: boolean
  isActive: boolean
}

export type Overview = {
  state: {
    kind: string
    bindingKey: string
    activeProposalId: string | null
    detail: Record<string, unknown>
  }
  layouts: { key: string; name: string; family: string }[]
  analyses: { analysisId: string; matchesCurrentSource: boolean }[]
  proposals: ProposalView[]
}

export function overviewOf(response: ApiResponse): Overview {
  return bodyOf<{ overview: Overview }>(response, 200).overview
}

export function getOverview(ctx: PermissionContext, scenario: ReferenceScenario): Promise<Overview> {
  return referenceRequest(ctx, scenario, 'GET').then(overviewOf)
}

export function analysisOf(response: ApiResponse, status = 200): AnalysisView {
  return bodyOf<{ analysis: AnalysisView }>(response, status).analysis
}

export function proposalOf(response: ApiResponse, status = 200): ProposalView {
  return bodyOf<{ proposal: ProposalView }>(response, status).proposal
}

export function assertError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, response.text)
  assert.equal(errorCodeOf(response), code)
}

export async function createAnalysis(
  ctx: PermissionContext,
  scenario: ReferenceScenario,
  input: {
    asset: { asset: { id: string }; version: { versionId: string } }
    startSeconds: number
    endSeconds: number
    requestKey?: string
  },
): Promise<AnalysisView> {
  const body = bodyOf<{ analysis: AnalysisView; replayed: boolean }>(
    await referenceRequest(ctx, scenario, 'POST', '/analyses', {
      assetId: input.asset.asset.id,
      versionId: input.asset.version.versionId,
      startSeconds: input.startSeconds,
      endSeconds: input.endSeconds,
      ...(input.requestKey === undefined ? {} : { requestKey: input.requestKey }),
    }),
    201,
  )
  assert.equal(body.replayed, false)
  return body.analysis
}

export async function activateProposal(
  ctx: PermissionContext,
  scenario: ReferenceScenario,
  proposalId: string,
): Promise<ProposalView> {
  const response = await referenceRequest(ctx, scenario, 'POST', `/proposals/${proposalId}/activate`, {})
  return proposalOf(response, 200)
}

export async function patchProposal(
  ctx: PermissionContext,
  scenario: ReferenceScenario,
  proposalId: string,
  body: unknown,
): Promise<ProposalView> {
  return proposalOf(await referenceRequest(ctx, scenario, 'PATCH', `/proposals/${proposalId}`, body), 200)
}

export async function createReferenceProposal(
  ctx: PermissionContext,
  scenario: ReferenceScenario,
  analysisId: string,
  body: unknown,
  status = 201,
): Promise<ProposalView> {
  return proposalOf(
    await referenceRequest(ctx, scenario, 'POST', `/analyses/${analysisId}/proposals`, body),
    status,
  )
}

export async function createLayoutProposal(
  ctx: PermissionContext,
  scenario: ReferenceScenario,
  body: unknown,
  status = 201,
): Promise<ProposalView> {
  return proposalOf(await referenceRequest(ctx, scenario, 'POST', '/layout-proposals', body), status)
}
