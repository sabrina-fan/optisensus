import { createHash } from 'node:crypto'
import { canonicalJson } from '../mp-003-contract.ts'
import { NO_REFERENCE_BINDING } from './interval.ts'
import type {
  ProposalKind,
  ProposalRecord,
  ReferenceAnalysisRecord,
  ReferenceScope,
  ReferenceState,
} from './types.ts'

export function syntheticState(scope: ReferenceScope): ReferenceState {
  return {
    id: '',
    scope,
    kind: 'no-reference',
    bindingKey: NO_REFERENCE_BINDING,
    detail: {},
    activeProposalId: null,
    updatedByUserId: '',
    createdAt: '',
    updatedAt: '',
  }
}

function stateKindForProposal(kind: ProposalKind): ReferenceState['kind'] {
  return kind === 'layouts' ? 'no-reference' : 'reference'
}

export function proposalMatchesState(proposal: ProposalRecord, state: ReferenceState): boolean {
  return proposal.bindingKey === state.bindingKey && state.kind === stateKindForProposal(proposal.kind)
}

export function analysisMatchesState(analysis: ReferenceAnalysisRecord, state: ReferenceState): boolean {
  return state.kind === 'reference' && analysis.bindingKey === state.bindingKey
}

function sameParameters(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  return canonicalJson(left) === canonicalJson(right)
}

function invocationParametersOf(proposal: ProposalRecord): Record<string, unknown> {
  const invocation = proposal.invocation
  return 'parameters' in invocation ? invocation.parameters : {}
}

export function proposalReplayConflicts(
  existing: ProposalRecord,
  expected: {
    kind: ProposalKind
    analysisId: string | null
    profileKey: string | null
    parameters: Record<string, unknown>
    frame?: number | undefined
    layoutKey?: string
  },
): boolean {
  if (existing.kind !== expected.kind || existing.analysisId !== expected.analysisId) return true
  if (existing.profileKey !== expected.profileKey) return true
  if (expected.kind === 'layouts') {
    return (
      existing.originalContent.layoutKey !== expected.layoutKey ||
      existing.originalContent.frame !== expected.frame
    )
  }
  return !sameParameters(invocationParametersOf(existing), expected.parameters)
}

export function modelIdempotencyKey(scope: ReferenceScope, requestKey: string): string {
  const payload = [scope.workspaceId, scope.ownerNamespace, scope.projectId, requestKey].join('|')
  return `cyref-${createHash('sha256').update(payload).digest('hex').slice(0, 56)}`
}
