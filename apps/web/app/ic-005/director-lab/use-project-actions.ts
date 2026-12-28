'use client'

import { applyDirectorProject, projectOf } from './document.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import {
  mutateProject,
  selectAllCameras,
  setCameraSelected,
  addCamera,
  addCharacter,
  selectCamera,
  updateCamera,
  type CameraPatch,
} from './project.ts'
import { editObject, type ObjectEdit } from './edit-object.ts'
import { errorMessage } from './capture.ts'
import type { MutableRefObject } from 'react'

type Options = {
  documentRef: MutableRefObject<LabDocument>
  commitDocument: (next: LabDocument) => void
  setActionError: (message: string | null) => void
}

export type ProjectActions = {
  updateScene: (patch: Partial<Pick<DirectorProject['scene'], 'backgroundColor' | 'showGrid'>>) => void
  editObject: (id: string, patch: ObjectEdit) => void
  addCharacter: () => void
  selectAll: (selected: boolean) => void
  toggleCamera: (id: string, selected: boolean) => void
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
    updateScene: (patch) =>
      update((project) =>
        mutateProject(project, (draft) => {
          Object.assign(draft.scene, patch)
        }),
      ),
    editObject: (id, patch) => update((project) => editObject(project, id, patch)),
    addCharacter: () => update((project) => addCharacter(project).project),
    selectAll: (selected) => update((p) => selectAllCameras(p, selected)),
    toggleCamera: (id, selected) => update((p) => setCameraSelected(p, id, selected)),
    addCamera: () => update((project) => addCamera(project).project),
    selectCamera: (cameraId) => update((project) => selectCamera(project, cameraId)),
    updateCamera: (cameraId, patch) => update((project) => updateCamera(project, cameraId, patch)),
  }
}
