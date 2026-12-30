'use client'

import { useState } from 'react'
import type { ImageCreationWorkspaceOption } from '../../../lib/image-creation-types.ts'
import { ImageCreationWorkspace } from './ImageCreationWorkspace.tsx'

export function ImageCreationWorkbench({
  accountId,
  workspaces,
}: {
  accountId: string
  workspaces: readonly ImageCreationWorkspaceOption[]
}) {
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '')
  const workspace = workspaces.find((item) => item.id === workspaceId)
  if (!workspace) return null
  return (
    <ImageCreationWorkspace
      key={workspace.storageScope}
      accountId={accountId}
      workspaces={workspaces}
      workspace={workspace}
      onWorkspaceChange={setWorkspaceId}
    />
  )
}
