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
]
