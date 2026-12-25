import type { OwnedTable } from './role-types.mts'

export const MANUSCRIPT_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_manuscript_revisions',
    model: 'ProjectManuscriptRevision',
    delegate: 'projectManuscriptRevision',
    role: 'project_app',
  },
]
