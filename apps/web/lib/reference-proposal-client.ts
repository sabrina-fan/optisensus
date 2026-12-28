import { readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import {
  parseReferenceAnalysisEnvelope,
  parseReferenceOverviewEnvelope,
  parseReferenceProposalEnvelope,
} from './reference-proposal-parsers.ts'
import type {
  ReferenceAnalysis,
  ReferenceOverview,
  ReferenceProposal,
  ReferenceProposalContent,
} from './reference-proposal-types.ts'

export class ReferenceProposalApiError extends Error {
  override readonly name = 'ReferenceProposalApiError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

export function referenceBasePath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/reference-proposals`
}

export function referenceVideoAssetsPath(workspaceId: string, projectId: string): string {
  return `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/assets`
}

function jsonInit(method: 'POST' | 'PATCH', body: unknown): RequestInit {
  return {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

async function requestObject(
  path: string,
  init: RequestInit | undefined,
  fallback: string,
): Promise<JsonRecord> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    credentials: 'same-origin',
  })
  const payload = await readJsonRecord(response)
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'REFERENCE_REQUEST_FAILED'
    throw new ReferenceProposalApiError(code, safeErrorMessage(payload, fallback), response.status)
  }
  if (!payload) throw new ReferenceProposalApiError('REFERENCE_RESPONSE_INVALID', fallback, response.status)
  return payload
}

async function parseOrThrow<T>(
  load: Promise<JsonRecord>,
  parse: (payload: unknown) => T | undefined,
  fallback: string,
): Promise<T> {
  const payload = await load
  const parsed = parse(payload)
  if (parsed === undefined) throw new ReferenceProposalApiError('REFERENCE_RESPONSE_INVALID', fallback, 200)
  return parsed
}

export function fetchReferenceOverview(base: string): Promise<ReferenceOverview> {
  return parseOrThrow(
    requestObject(base, undefined, '参考片研究加载失败'),
    parseReferenceOverviewEnvelope,
    '参考片研究响应异常',
  )
}

export function fetchReferenceAnalysis(base: string, analysisId: string): Promise<ReferenceAnalysis> {
  return parseOrThrow(
    requestObject(`${base}/analyses/${encodeURIComponent(analysisId)}`, undefined, '参考片分析加载失败'),
    parseReferenceAnalysisEnvelope,
    '参考片分析响应异常',
  )
}

export function analyzeReference(
  base: string,
  input: {
    sampling?: 'proposal'
    assetId: string
    versionId: string
    startSeconds: number
    endSeconds: number
  },
): Promise<ReferenceAnalysis> {
  return parseOrThrow(
    requestObject(`${base}/analyses`, jsonInit('POST', input), '参考片区间分析失败'),
    parseReferenceAnalysisEnvelope,
    '参考片分析响应异常',
  )
}

export function createReferenceProposal(
  base: string,
  analysisId: string,
  input: { profileKey: string },
): Promise<ReferenceProposal> {
  return parseOrThrow(
    requestObject(
      `${base}/analyses/${encodeURIComponent(analysisId)}/proposals`,
      jsonInit('POST', input),
      '参考片风格提案生成失败',
    ),
    parseReferenceProposalEnvelope,
    '风格提案响应异常',
  )
}

export function createReferenceLayoutProposal(
  base: string,
  input: { layoutKey: string; frame?: number },
): Promise<ReferenceProposal> {
  return parseOrThrow(
    requestObject(`${base}/layout-proposals`, jsonInit('POST', input), '排版提案生成失败'),
    parseReferenceProposalEnvelope,
    '排版提案响应异常',
  )
}

export function editReferenceProposal(
  base: string,
  proposalId: string,
  input: { expectedRevision: number; changes: Partial<ReferenceProposalContent> },
): Promise<ReferenceProposal> {
  return parseOrThrow(
    requestObject(
      `${base}/proposals/${encodeURIComponent(proposalId)}`,
      jsonInit('PATCH', input),
      '风格提案保存失败',
    ),
    parseReferenceProposalEnvelope,
    '风格提案响应异常',
  )
}

export function activateReferenceProposal(base: string, proposalId: string): Promise<ReferenceProposal> {
  return parseOrThrow(
    requestObject(
      `${base}/proposals/${encodeURIComponent(proposalId)}/activate`,
      jsonInit('POST', {}),
      '风格提案启用失败',
    ),
    parseReferenceProposalEnvelope,
    '风格提案响应异常',
  )
}

export function referenceErrorText(cause: unknown, fallback: string): string {
  if (cause instanceof ReferenceProposalApiError) return `${cause.message}（${cause.code}）`
  if (cause instanceof Error && cause.message.length > 0) return cause.message
  return fallback
}

export async function visionRequest(base: string, suffix: string, body?: unknown) {
  const response = await requestObject(
    base + '/vision' + suffix,
    body === undefined ? undefined : jsonInit('POST', body),
    '图文研究请求失败',
  )
  if (response.status !== 'ok') throw new Error('图文研究未成功')
  return response
}
