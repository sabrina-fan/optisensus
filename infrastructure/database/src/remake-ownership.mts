import type { OwnedTable } from './role-types.mts'

export const REMAKE_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'remake_references',
    model: 'RemakeReference',
    delegate: 'remakeReference',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'remake_frame_bases',
    model: 'RemakeFrameBase',
    delegate: 'remakeFrameBase',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'remake_plans',
    model: 'RemakePlan',
    delegate: 'remakePlan',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'remake_plan_versions',
    model: 'RemakePlanVersion',
    delegate: 'remakePlanVersion',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'remake_runs',
    model: 'RemakeRun',
    delegate: 'remakeRun',
    role: 'canvas_app',
  },
]
