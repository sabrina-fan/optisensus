import type { OwnedTable } from './role-types.mts'

export const SCRIPT_VIDEO_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'script_video_copies',
    model: 'ScriptVideoCopy',
    delegate: 'scriptVideoCopy',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'script_video_versions',
    model: 'ScriptVideoVersion',
    delegate: 'scriptVideoVersion',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'script_video_tasks',
    model: 'ScriptVideoTask',
    delegate: 'scriptVideoTask',
    role: 'project_app',
  },
  {
    owner: 'platform/project',
    schema: 'business',
    table: 'script_video_renders',
    model: 'ScriptVideoRender',
    delegate: 'scriptVideoRender',
    role: 'project_app',
  },
]
