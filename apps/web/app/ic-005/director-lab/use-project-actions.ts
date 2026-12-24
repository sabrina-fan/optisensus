'use client'

import { applyDirectorProject, projectOf } from './document.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import { addCamera, addCharacter, selectCamera, updateCamera, type CameraPatch } from './project.ts'
import { errorMessage } from './capture.ts'
import type { MutableRefObject } from 'react'

type Options = {
  documentRef: MutableRefObject<LabDocument>
  commitDocument: (next: LabDocument) => void
  setActionError: (message: string | null) => void
}

export type ProjectActions = {
  addCharacter: () => void
  addCamera: () => void
  selectCamera: (cameraId: string) => void
  updateCamera: (cameraId: string, patch: CameraPatch) => void
}

export function useProjectActions(options: Options): ProjectActions {
  const { documentRef, commitDocument, setActionError } = options
  const update = (updater: (project: DirectorProject) => DirectorProject): void => {
    try {
      const current = projectOf(documentRef.current)
      const next = updater(current)
      if (next !== current) commitDocument(applyDirectorProject(documentRef.current, next))
      setActionError(null)
    } catch (error) {
      setActionError(errorMessage(error))
    }
  }
  return {
    addCharacter: () => update((project) => addCharacter(project).project),
    addCamera: () => update((project) => addCamera(project).project),
    selectCamera: (cameraId) => update((project) => selectCamera(project, cameraId)),
    updateCamera: (cameraId, patch) => update((project) => updateCamera(project, cameraId, patch)),
  }
}
