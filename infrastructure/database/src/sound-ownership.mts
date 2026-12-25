import type { OwnedTable } from './role-types.mts'

export const SOUND_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_sound_revisions',
    model: 'ProjectSoundRevision',
    delegate: 'projectSoundRevision',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_sound_exports',
    model: 'ProjectSoundExport',
    delegate: 'projectSoundExport',
    role: 'project_app',
  },
]
