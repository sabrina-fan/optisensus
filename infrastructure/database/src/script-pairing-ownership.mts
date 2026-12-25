import type { OwnedTable } from './role-types.mts'

export const SCRIPT_PAIRING_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_script_documents',
    model: 'ProjectScriptDocument',
    delegate: 'projectScriptDocument',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_script_videos',
    model: 'ProjectScriptVideo',
    delegate: 'projectScriptVideo',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_script_drafts',
    model: 'ProjectScriptDraft',
    delegate: 'projectScriptDraft',
    role: 'project_app',
  },
]
