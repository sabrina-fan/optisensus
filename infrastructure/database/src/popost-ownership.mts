import type { OwnedTable } from './role-types.mts'

export const POPOST_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'popost_projects',
    model: 'PopostProject',
    delegate: 'popostProject',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'popost_versions',
    model: 'PopostVersion',
    delegate: 'popostVersion',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'popost_renders',
    model: 'PopostRender',
    delegate: 'popostRender',
    role: 'project_app',
  },
]
