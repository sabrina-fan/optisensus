'use client'

import { useCallback, useState, type Dispatch, type SetStateAction } from 'react'
import type { VideoReferenceRole } from '../../../../../../lib/video-generation-types.ts'
import {
  draftWithAddedReference,
  draftWithAspectRatio,
  draftWithCount,
  draftWithParameter,
  draftWithReferenceAsset,
  draftWithReferenceRole,
  draftWithoutReference,
  selectModelDraft,
} from './video-workspace-draft.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import type { VideoCatalog } from './use-video-catalog.ts'
import type { VideoSession } from './use-video-session.ts'

export type VideoFormState = {
  formErrors: string[]
  setFormErrors: Dispatch<SetStateAction<string[]>>
  publicState: Pick<
    VideoWorkspaceController,
    | 'formErrors'
    | 'selectModel'
    | 'setParameter'
    | 'setAspectRatio'
    | 'setCount'
    | 'addReference'
    | 'setReferenceRole'
    | 'setReferenceAsset'
    | 'removeReference'
  >
}

export function useVideoForm(catalog: VideoCatalog, session: VideoSession): VideoFormState {
  const { policies, selectedPolicy, setDraft } = catalog
  const { setNotice } = session
  const [formErrors, setFormErrors] = useState<string[]>([])
  const selectModel = useCallback(
    (profileKey: string) => {
      const next = selectModelDraft(policies, profileKey)
      if (next === undefined) return
      setDraft(next)
      setFormErrors([])
      setNotice(null)
    },
    [policies, setDraft, setNotice],
  )
  const setParameter = useCallback(
    (name: string, value: string | boolean) =>
      setDraft((current) => draftWithParameter(current, name, value)),
    [setDraft],
  )
  const setAspectRatio = useCallback(
    (value: string) => setDraft((current) => draftWithAspectRatio(current, value)),
    [setDraft],
  )
  const setCount = useCallback(
    (value: number) => setDraft((current) => draftWithCount(current, value)),
    [setDraft],
  )
  const addReference = useCallback<VideoWorkspaceController['addReference']>(
    (choice) => setDraft((current) => draftWithAddedReference(current, selectedPolicy, choice)),
    [selectedPolicy, setDraft],
  )
  const setReferenceRole = useCallback(
    (id: string, role: VideoReferenceRole) =>
      setDraft((current) => draftWithReferenceRole(current, id, role)),
    [setDraft],
  )
  const setReferenceAsset = useCallback(
    (id: string, assetId: string) => setDraft((current) => draftWithReferenceAsset(current, id, assetId)),
    [setDraft],
  )
  const removeReference = useCallback(
    (id: string) => setDraft((current) => draftWithoutReference(current, id)),
    [setDraft],
  )
  const publicState = {
    formErrors,
    selectModel,
    setParameter,
    setAspectRatio,
    setCount,
    addReference,
    setReferenceRole,
    setReferenceAsset,
    removeReference,
  }
  return { formErrors, setFormErrors, publicState }
}
