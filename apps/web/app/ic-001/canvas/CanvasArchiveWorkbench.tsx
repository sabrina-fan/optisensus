'use client'

import { useState } from 'react'
import type { CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { CanvasArchiveWorkspace } from './CanvasArchiveWorkspace.tsx'

export type { CanvasWorkspaceOption } from './canvas-archive-model.ts'

export function CanvasArchiveWorkbench({
  workspaces,
  canvasId,
}: {
  canvasId?: string | undefined
  workspaces: readonly CanvasWorkspaceOption[]
}) {
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '')
  return (
    <CanvasArchiveWorkspace
      key={workspaceId}
      canvasId={canvasId}
      workspaces={workspaces}
      workspaceId={workspaceId}
      onWorkspaceChange={setWorkspaceId}
    />
  )
}
