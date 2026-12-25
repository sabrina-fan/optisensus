import type { OwnedTable } from './role-types.mts'

export const EDIT_APPROVAL_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_edit_approval_flows',
    model: 'ProjectEditApprovalFlow',
    delegate: 'projectEditApprovalFlow',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_edit_approval_events',
    model: 'ProjectEditApprovalEvent',
    delegate: 'projectEditApprovalEvent',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_edit_approval_checkpoints',
    model: 'ProjectEditApprovalCheckpoint',
    delegate: 'projectEditApprovalCheckpoint',
    role: 'project_app',
  },
]
