'use client'

import { useState } from 'react'
import type { ImageCreationWorkspaceOption } from '../../../lib/image-creation-types.ts'
import { ImageCreationWorkspace } from './ImageCreationWorkspace.tsx'

export function ImageCreationWorkbench({
  workspaces,
}: {
  workspaces: readonly ImageCreationWorkspaceOption[]
}) {
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '')
  return (
    <ImageCreationWorkspace
      key={workspaceId}
      workspaces={workspaces}
      workspaceId={workspaceId}
      onWorkspaceChange={setWorkspaceId}
    />
  )
}
