'use client'

import { useCallback, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type {
  ReferenceMutationResult,
  ReferenceRole,
  ReferenceState,
  WardrobeExtractionResult,
} from '../../../../../../lib/jm-reference-types.ts'
import type { LatestRequestGate } from './latest-request.ts'
import { useLatestRequest } from './use-latest-request.ts'

export type RoleErrors = Record<ReferenceRole, string | null>

export const EMPTY_ROLE_ERRORS: RoleErrors = {
  person: null,
  product: null,
  location: null,
  scene_image: null,
  wardrobe: null,
}

export type ReferenceStorage = {
  state: ReferenceState | null
  setState: Dispatch<SetStateAction<ReferenceState | null>>
  loading: boolean
  setLoading: Dispatch<SetStateAction<boolean>>
  error: string | null
  setError: Dispatch<SetStateAction<string | null>>
  roleErrors: RoleErrors
  setRoleErrors: Dispatch<SetStateAction<RoleErrors>>
  lastResults: Partial<Record<ReferenceRole, ReferenceMutationResult>>
  setLastResults: Dispatch<SetStateAction<Partial<Record<ReferenceRole, ReferenceMutationResult>>>>
  previewUrls: Partial<Record<ReferenceRole, string>>
  setPreviewUrls: Dispatch<SetStateAction<Partial<Record<ReferenceRole, string>>>>
  wardrobeError: string | null
  setWardrobeError: Dispatch<SetStateAction<string | null>>
  wardrobeLastResult: WardrobeExtractionResult | null
  setWardrobeLastResult: Dispatch<SetStateAction<WardrobeExtractionResult | null>>
  wardrobePreviewUrl: string | null
  setWardrobePreviewUrl: Dispatch<SetStateAction<string | null>>
  copyError: string | null
  setCopyError: Dispatch<SetStateAction<string | null>>
  reconfirmError: string | null
  setReconfirmError: Dispatch<SetStateAction<string | null>>
  refreshNonce: number
  previewRequests: LatestRequestGate
  previousTaskId: RefObject<string | null>
  refresh: () => void
}

export function useReferenceStorage(): ReferenceStorage {
  const [state, setState] = useState<ReferenceState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [roleErrors, setRoleErrors] = useState<RoleErrors>(EMPTY_ROLE_ERRORS)
  const [lastResults, setLastResults] = useState<Partial<Record<ReferenceRole, ReferenceMutationResult>>>({})
  const [previewUrls, setPreviewUrls] = useState<Partial<Record<ReferenceRole, string>>>({})
  const [wardrobeError, setWardrobeError] = useState<string | null>(null)
  const [wardrobeLastResult, setWardrobeLastResult] = useState<WardrobeExtractionResult | null>(null)
  const [wardrobePreviewUrl, setWardrobePreviewUrl] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [reconfirmError, setReconfirmError] = useState<string | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const previewRequests = useLatestRequest()
  const previousTaskId = useRef<string | null>(null)
  const refresh = useCallback(() => setRefreshNonce((value) => value + 1), [])
  return {
    state,
    setState,
    loading,
    setLoading,
    error,
    setError,
    roleErrors,
    setRoleErrors,
    lastResults,
    setLastResults,
    previewUrls,
    setPreviewUrls,
    wardrobeError,
    setWardrobeError,
    wardrobeLastResult,
    setWardrobeLastResult,
    wardrobePreviewUrl,
    setWardrobePreviewUrl,
    copyError,
    setCopyError,
    reconfirmError,
    setReconfirmError,
    refreshNonce,
    previewRequests,
    previousTaskId,
    refresh,
  }
}
