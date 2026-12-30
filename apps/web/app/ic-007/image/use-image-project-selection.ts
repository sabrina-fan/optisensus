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
  const query = new URLSearchParams(window.location.search)
  if (query.has('projectId')) {
    const ids = query.getAll('projectId')
    return ids.length === 1 && projects.some((p) => p.id === ids[0]) ? ids[0]! : ''
  }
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
      const url = new URL(window.location.href)
      if (url.searchParams.has('projectId')) {
        url.searchParams.set('projectId', nextId)
        window.history.replaceState(window.history.state, '', url)
      }
      setProjectId(nextId)
      saveSelectedProject(storageScope, nextId)
    },
    [storageScope],
  )

  return { projects, projectsLoading, projectsError, projectId, selectProject, reloadProjects }
}
