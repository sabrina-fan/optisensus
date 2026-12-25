import { requestDigestOf } from './observability-records.js'
import type { ReferenceContextService } from './reference-context.service.js'
import type { ReferenceHttpScope } from './reference-http-support.js'
import type { ProposalRecord, ReferenceAnalysisRecord } from './reference-proposals/types.js'

export async function recordAnalysisAudit(
  context: ReferenceContextService,
  input: {
    scope: ReferenceHttpScope
    action: string
    record: ReferenceAnalysisRecord
    started: number
    body: unknown
  },
): Promise<void> {
  const { scope, action, record, started, body } = input
  await context.audit(scope, action, {
    resourceType: 'reference_analysis',
    resourceId: record.id,
    requestDigest: requestDigestOf(body),
    durationMs: Date.now() - started,
    resultSummary: {
      operation: 'analyze',
      assetId: record.source.assetId,
      versionId: record.source.versionId,
      frameCount: record.frames.length,
      startSeconds: record.interval.startSeconds,
      endSeconds: record.interval.endSeconds,
    },
  })
}

export async function recordProposalAudit(
  context: ReferenceContextService,
  input: {
    scope: ReferenceHttpScope
    action: string
    record: ProposalRecord
    started: number
    body: unknown
    summary: Record<string, unknown>
  },
): Promise<void> {
  const { scope, action, record, started, body, summary } = input
  await context.audit(scope, action, {
    resourceType: 'style_proposal',
    resourceId: record.id,
    requestDigest: requestDigestOf(body),
    durationMs: Date.now() - started,
    resultSummary: { operation: record.kind, revision: record.revision, ...summary },
  })
}
