'use client'

import { useCallback, useEffect, useState } from 'react'
import { fetchImageProjects } from '../../../lib/image-creation-client.ts'
import { loadSelectedProject, saveSelectedProject } from '../../../lib/image-creation-storage.ts'
import type { ImageCreationProjectOption } from '../../../lib/image-creation-types.ts'

function pickProjectId(
  storageScope: string,
  projects: readonly ImageCreationProjectOption[],
  current: string,
): string {
  if (current && projects.some((project) => project.id === current)) return current
  const stored = loadSelectedProject(storageScope)
  if (stored && projects.some((project) => project.id === stored)) return stored
  return projects[0]?.id ?? ''
}

export function useImageProjectSelection(workspaceId: string, storageScope: string) {
  const [projects, setProjects] = useState<ImageCreationProjectOption[]>([])
  const [projectsLoading, setProjectsLoading] = useState(true)
  const [projectsError, setProjectsError] = useState('')
  const [projectId, setProjectId] = useState('')

  const reloadProjects = useCallback(async () => {
    setProjectsLoading(true)
    setProjectsError('')
    const result = await fetchImageProjects(workspaceId)
    if (result.ok) {
      setProjects(result.projects)
      setProjectId((current) => pickProjectId(storageScope, result.projects, current))
    } else {
      setProjects([])
      setProjectsError(result.error.message)
      setProjectId('')
    }
    setProjectsLoading(false)
  }, [workspaceId, storageScope])

  useEffect(() => {
    void reloadProjects()
  }, [reloadProjects])

  const selectProject = useCallback(
    (nextId: string) => {
      setProjectId(nextId)
      saveSelectedProject(storageScope, nextId)
    },
    [storageScope],
  )

  return { projects, projectsLoading, projectsError, projectId, selectProject, reloadProjects }
}
