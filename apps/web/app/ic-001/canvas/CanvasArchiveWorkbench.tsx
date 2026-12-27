'use client'

import type { ShellWorkspaceGroup } from '@optisensus/ui'
import { useState } from 'react'
import type { CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { CanvasArchiveWorkspace } from './CanvasArchiveWorkspace.tsx'

export type { CanvasWorkspaceOption } from './canvas-archive-model.ts'

export function CanvasArchiveWorkbench({
  workspaces,
  navigation,
  canvasId,
}: {
  navigation?: readonly ShellWorkspaceGroup[] | undefined
  canvasId?: string | undefined
  workspaces: readonly CanvasWorkspaceOption[]
}) {
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '')
  return (
    <CanvasArchiveWorkspace
      key={workspaceId}
      navigation={navigation}
      canvasId={canvasId}
      workspaces={workspaces}
      workspaceId={workspaceId}
      onWorkspaceChange={setWorkspaceId}
    />
  )
}
