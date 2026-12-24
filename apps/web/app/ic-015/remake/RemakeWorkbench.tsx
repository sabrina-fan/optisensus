'use client'

import { useState } from 'react'
import type { RemakeWorkspaceOption } from '../../../lib/remake-types.ts'
import { RemakeWorkspace } from './RemakeWorkspace.tsx'

export function RemakeWorkbench({ workspaces }: { workspaces: readonly RemakeWorkspaceOption[] }) {
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '')
  return (
    <RemakeWorkspace
      key={workspaceId}
      workspaces={workspaces}
      workspaceId={workspaceId}
      onWorkspaceChange={setWorkspaceId}
    />
  )
}
