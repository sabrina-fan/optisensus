import type { OwnedTable } from './role-types.mts'

export const REFERENCE_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_reference_analyses',
    model: 'ProjectReferenceAnalysis',
    delegate: 'projectReferenceAnalysis',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_style_proposals',
    model: 'ProjectStyleProposal',
    delegate: 'projectStyleProposal',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_reference_states',
    model: 'ProjectReferenceState',
    delegate: 'projectReferenceState',
    role: 'project_app',
  },
]
