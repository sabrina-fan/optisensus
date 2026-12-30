'use client'

import { useGenerationHistory } from '../../../lib/use-generation-history.ts'
import { useCallback } from 'react'
import { createStoreTask, useImageGenerationActions } from './use-image-generation-actions.ts'
import { useImageProjectResources } from './use-image-project-resources.ts'
import { useImageProjectSelection } from './use-image-project-selection.ts'
import { useImageReferenceActions } from './use-image-reference-actions.ts'
import { useImageSession } from './use-image-session.ts'
import type { ImageCreationWorkspaceOption } from '../../../lib/image-creation-types.ts'

function useRefreshAll(
  selection: ReturnType<typeof useImageProjectSelection>,
  resources: ReturnType<typeof useImageProjectResources>,
) {
  const { reloadProjects } = selection
  const { reloadAssets, reloadCapabilities } = resources
  return useCallback(async () => {
    await Promise.all([reloadProjects(), reloadCapabilities(), reloadAssets()])
  }, [reloadProjects, reloadCapabilities, reloadAssets])
}

function useImageHistory(
  accountId: string,
  workspaceId: string,
  projectId: string,
  session: ReturnType<typeof useImageSession>,
) {
  const history = useGenerationHistory(
    { kind: 'image', accountId, workspaceId, projectId },
    session.hydrated ? session.tasks : [],
  )
  const selectedTask =
    history.tasks.find((task) => task.id === session.selectedTaskId) ?? history.tasks[0] ?? null
  if (selectedTask?.invocation && !selectedTask.invocationId) {
    return { history, selectedTask: { ...selectedTask, invocationId: selectedTask.invocation.invocationId } }
  }
  return { history, selectedTask }
}

export function useImageCreationWorkspace(
  accountId: string,
  activeWorkspace: ImageCreationWorkspaceOption,
  workspaces: readonly ImageCreationWorkspaceOption[],
) {
  const { id: workspaceId, storageScope } = activeWorkspace
  const selection = useImageProjectSelection(workspaceId, storageScope)
  const resources = useImageProjectResources(workspaceId, selection.projectId)
  const session = useImageSession(
    storageScope,
    selection.projectId,
    resources.capabilities,
    resources.capabilitiesLoading,
  )
  const selectedProject = selection.projects.find((item) => item.id === selection.projectId)
  const canWrite = activeWorkspace.canWrite && selectedProject?.canWrite === true
  const storeTask = createStoreTask(session.setTasks, session.setSelectedTaskId)
  const generation = useImageGenerationActions({
    storageScope,
    workspaceId,
    projectId: selection.projectId,
    canWrite,
    draft: session.draft,
    capabilities: resources.capabilities,
    assets: resources.assets,
    storeTask,
    reloadAssets: resources.reloadAssets,
  })
  const { history, selectedTask } = useImageHistory(accountId, workspaceId, selection.projectId, session)
  const references = useImageReferenceActions({
    taskId: selectedTask?.id ?? null,
    workspaceId,
    projectId: selection.projectId,
    canWrite,
    draft: session.draft,
    setDraft: session.setDraft,
    appendAsset: resources.appendAsset,
  })
  const refresh = useRefreshAll(selection, resources)
  const busy = generation.action.state === 'working' || references.upload.state === 'uploading'
  return {
    workspaceId,
    workspaces,
    activeWorkspace,
    canWrite,
    busy,
    selectedTask,
    refresh,
    ...selection,
    ...resources,
    ...session,
    history,
    tasks: history.tasks,
    ...generation,
    ...references,
  }
}

export type ImageCreationController = ReturnType<typeof useImageCreationWorkspace>
export type { ImageCreationWorkspaceOption }
