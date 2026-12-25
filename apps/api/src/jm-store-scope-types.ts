import type { JmWorkbench } from './jm/types.js'

export type JmScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: JmWorkbench
}

export type JmProjectScope = JmScope & { projectId: string }
