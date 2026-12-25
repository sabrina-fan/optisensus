import type { OwnedTable } from './role-types.mts'

export const PROJECT_HISTORY_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_history_versions',
    model: 'ProjectHistoryVersion',
    delegate: 'projectHistoryVersion',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_history_references',
    model: 'ProjectHistoryReference',
    delegate: 'projectHistoryReference',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_history_access_grants',
    model: 'ProjectHistoryAccessGrant',
    delegate: 'projectHistoryAccessGrant',
    role: 'project_app',
  },
]
