import type { OwnedTable } from './role-types.mts'

export const DEPTH_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'depth_jobs',
    model: 'DepthJob',
    delegate: 'depthJob',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'depth_artifacts',
    model: 'DepthArtifact',
    delegate: 'depthArtifact',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'depth_hold_outbox',
    model: 'DepthHoldOutbox',
    delegate: 'depthHoldOutbox',
    role: 'canvas_app',
  },
]
