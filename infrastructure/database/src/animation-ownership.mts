import type { OwnedTable } from './role-types.mts'

export const ANIMATION_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_animation_snapshots',
    model: 'ProjectAnimationSnapshot',
    delegate: 'projectAnimationSnapshot',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'project_animation_renders',
    model: 'ProjectAnimationRender',
    delegate: 'projectAnimationRender',
    role: 'project_app',
  },
]
