import type { OwnedTable } from './role-types.mts'

export const EDIT_REVISION_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_edit_annotations',
    model: 'ProjectEditAnnotation',
    delegate: 'projectEditAnnotation',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_edit_revisions',
    model: 'ProjectEditRevision',
    delegate: 'projectEditRevision',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_edit_patches',
    model: 'ProjectEditPatch',
    delegate: 'projectEditPatch',
    role: 'project_app',
  },
]
