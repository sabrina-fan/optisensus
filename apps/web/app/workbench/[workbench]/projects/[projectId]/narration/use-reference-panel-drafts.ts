'use client'

import { useState } from 'react'
import { emptyReferenceCropDraft, emptyReferenceTrimDraft } from '../../../../../../lib/jm-reference-form.ts'
import type {
  ReferenceCropDraft,
  ReferenceRole,
  ReferenceTrimDraft,
} from '../../../../../../lib/jm-reference-types.ts'
import type { TrimRole } from './reference-panel-format.ts'

export type ReferencePanelDraftState = {
  crops: Record<ReferenceRole, ReferenceCropDraft>
  trims: Record<TrimRole, ReferenceTrimDraft>
  files: Partial<Record<ReferenceRole, File>>
  attachVersions: Record<ReferenceRole, string>
  wardrobeCrop: ReferenceCropDraft
  setCropField: (role: ReferenceRole, field: keyof ReferenceCropDraft, value: string) => void
  setTrimField: (role: TrimRole, field: keyof ReferenceTrimDraft, value: string) => void
  setFile: (role: ReferenceRole, file: File | undefined) => void
  setAttachVersion: (role: ReferenceRole, value: string) => void
  setWardrobeCropField: (field: keyof ReferenceCropDraft, value: string) => void
}

type CropDrafts = Pick<
  ReferencePanelDraftState,
  'crops' | 'trims' | 'wardrobeCrop' | 'setCropField' | 'setTrimField' | 'setWardrobeCropField'
>

type FileDrafts = Pick<ReferencePanelDraftState, 'files' | 'attachVersions' | 'setFile' | 'setAttachVersion'>

function useReferencePanelCropDrafts(): CropDrafts {
  const [crops, setCrops] = useState<Record<ReferenceRole, ReferenceCropDraft>>({
    person: emptyReferenceCropDraft(),
    product: emptyReferenceCropDraft(),
    location: emptyReferenceCropDraft(),
    scene_image: emptyReferenceCropDraft(),
    wardrobe: emptyReferenceCropDraft(),
  })
  const [trims, setTrims] = useState<Record<TrimRole, ReferenceTrimDraft>>({
    person: emptyReferenceTrimDraft(),
    product: emptyReferenceTrimDraft(),
    location: emptyReferenceTrimDraft(),
  })
  const [wardrobeCrop, setWardrobeCrop] = useState<ReferenceCropDraft>(emptyReferenceCropDraft())
  const setCropField = (role: ReferenceRole, field: keyof ReferenceCropDraft, value: string) => {
    setCrops((previous) => ({
      ...previous,
      [role]: { ...previous[role], [field]: value },
    }))
  }
  const setTrimField = (role: TrimRole, field: keyof ReferenceTrimDraft, value: string) => {
    setTrims((previous) => ({
      ...previous,
      [role]: { ...previous[role], [field]: value },
    }))
  }
  const setWardrobeCropField = (field: keyof ReferenceCropDraft, value: string) => {
    setWardrobeCrop((previous) => ({ ...previous, [field]: value }))
  }
  return { crops, trims, wardrobeCrop, setCropField, setTrimField, setWardrobeCropField }
}

function useReferencePanelFileDrafts(): FileDrafts {
  const [files, setFiles] = useState<Partial<Record<ReferenceRole, File>>>({})
  const [attachVersions, setAttachVersions] = useState<Record<ReferenceRole, string>>({
    person: '',
    product: '',
    location: '',
    scene_image: '',
    wardrobe: '',
  })
  const setFile = (role: ReferenceRole, file: File | undefined) => {
    setFiles((previous) => {
      const next = { ...previous }
      if (file) next[role] = file
      else delete next[role]
      return next
    })
  }
  const setAttachVersion = (role: ReferenceRole, value: string) => {
    setAttachVersions((previous) => ({ ...previous, [role]: value }))
  }
  return { files, attachVersions, setFile, setAttachVersion }
}

export function useReferencePanelDrafts(): ReferencePanelDraftState {
  const cropDrafts = useReferencePanelCropDrafts()
  const fileDrafts = useReferencePanelFileDrafts()
  return { ...cropDrafts, ...fileDrafts }
}
