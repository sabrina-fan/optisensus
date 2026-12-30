import type { OwnedTable } from './role-types.mts'

export const CANVAS_OWNERSHIP: readonly OwnedTable[] = [
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'canvas_node_orders',
    model: 'CanvasNodeOrder',
    delegate: 'canvasNodeOrder',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'canvas_projects',
    model: 'CanvasProject',
    delegate: 'canvasProject',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'canvas_assistant_grants',
    model: 'CanvasAssistantGrant',
    delegate: 'canvasAssistantGrant',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'canvas_assistant_changes',
    model: 'CanvasAssistantChange',
    delegate: 'canvasAssistantChange',
    role: 'canvas_app',
  },
  {
    owner: 'platform/canvas',
    schema: 'business',
    table: 'canvas_assistant_audit',
    model: 'CanvasAssistantAudit',
    delegate: 'canvasAssistantAudit',
    role: 'canvas_app',
  },
]
