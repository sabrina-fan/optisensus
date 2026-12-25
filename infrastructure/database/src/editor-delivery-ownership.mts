import type { OwnedTable } from './role-types.mts'

export const PROJECT_EDITING_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_editing_revisions',
    model: 'ProjectEditingRevision',
    delegate: 'projectEditingRevision',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_pause_trim_analyses',
    model: 'ProjectPauseTrimAnalysis',
    delegate: 'projectPauseTrimAnalysis',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_handoffs',
    model: 'ProjectHandoff',
    delegate: 'projectHandoff',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_exports',
    model: 'ProjectExport',
    delegate: 'projectExport',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_export_items',
    model: 'ProjectExportItem',
    delegate: 'projectExportItem',
    role: 'project_app',
  },
]
