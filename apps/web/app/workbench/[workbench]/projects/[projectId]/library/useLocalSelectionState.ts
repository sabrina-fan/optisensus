'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { LibraryComparison, SelectedLocalFile } from '../../../../../../lib/library-types.ts'
import {
  buildUploadPlan,
  compareLocalFiles,
  errorText,
  fillCategories,
  initialSelection,
  performUpload,
  toggleInSet,
  type PlanResult,
} from './local-selection-model.ts'

type ValueSetter<T> = Dispatch<SetStateAction<T>>

type SelectionStateStore = {
  manifest: SelectedLocalFile[]
  comparison: LibraryComparison | null
  selected: Set<string>
  categories: Record<string, string>
  comparing: boolean
  purpose: string
  bookId: string
  uploading: boolean
  error: string
  notice: string
  setManifest: ValueSetter<SelectedLocalFile[]>
  setComparison: ValueSetter<LibraryComparison | null>
  setSelected: ValueSetter<Set<string>>
  setCategories: ValueSetter<Record<string, string>>
  setComparing: ValueSetter<boolean>
  setPurpose: ValueSetter<string>
  setBookId: ValueSetter<string>
  setUploading: ValueSetter<boolean>
  setError: ValueSetter<string>
  setNotice: ValueSetter<string>
  resetForBase: () => void
}

type SelectionRequestControl = {
  sequence: { current: number }
  comparingOperation: { current: number | null }
  uploadingOperation: { current: number | null }
  mounted: { current: boolean }
  baseRef: { current: string }
}

type SelectionOperationContext = {
  base: string
  control: SelectionRequestControl
  store: SelectionStateStore
  onItemsChanged: () => Promise<void>
}

function useSelectionState(): SelectionStateStore {
  const [manifest, setManifest] = useState<SelectedLocalFile[]>([])
  const [comparison, setComparison] = useState<LibraryComparison | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [categories, setCategories] = useState<Record<string, string>>({})
  const [comparing, setComparing] = useState(false)
  const [purpose, setPurpose] = useState('footage')
  const [bookId, setBookId] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const resetForBase = useCallback(() => {
    setManifest([])
    setComparison(null)
    setSelected(new Set())
    setCategories({})
    setComparing(false)
    setPurpose('footage')
    setBookId('')
    setUploading(false)
    setError('')
    setNotice('')
  }, [])
  return {
    manifest,
    comparison,
    selected,
    categories,
    comparing,
    purpose,
    bookId,
    uploading,
    error,
    notice,
    setManifest,
    setComparison,
    setSelected,
    setCategories,
    setComparing,
    setPurpose,
    setBookId,
    setUploading,
    setError,
    setNotice,
    resetForBase,
  }
}

function useSelectionControl(base: string, resetForBase: () => void): SelectionRequestControl {
  const sequence = useRef(0)
  const comparingOperation = useRef<number | null>(null)
  const uploadingOperation = useRef<number | null>(null)
  const mounted = useRef(true)
  const baseRef = useRef(base)
  baseRef.current = base
  const lastBase = useRef(base)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      sequence.current += 1
      comparingOperation.current = null
      uploadingOperation.current = null
    }
  }, [])
  useEffect(() => {
    if (lastBase.current === base) return
    lastBase.current = base
    sequence.current += 1
    comparingOperation.current = null
    uploadingOperation.current = null
    resetForBase()
  }, [base, resetForBase])
  return { sequence, comparingOperation, uploadingOperation, mounted, baseRef }
}

function isSelectionAlive(context: SelectionOperationContext): boolean {
  return context.control.mounted.current && context.control.baseRef.current === context.base
}

function isComparisonActive(context: SelectionOperationContext, token: number): boolean {
  return (
    isSelectionAlive(context) &&
    context.control.sequence.current === token &&
    context.control.comparingOperation.current === token
  )
}

function isUploadActive(context: SelectionOperationContext, token: number): boolean {
  return (
    isSelectionAlive(context) &&
    context.control.sequence.current === token &&
    context.control.uploadingOperation.current === token
  )
}

function applySelectionResult(
  context: SelectionOperationContext,
  result: LibraryComparison,
  keep: Set<string> | null,
): void {
  if (!isSelectionAlive(context)) return
  context.store.setComparison(result)
  context.store.setSelected(keep ?? initialSelection(result.files))
  context.store.setCategories((previous) => fillCategories(previous, result.files))
}

function beginComparison(context: SelectionOperationContext): number {
  const token = (context.control.sequence.current += 1)
  context.control.comparingOperation.current = token
  context.store.setComparing(true)
  context.store.setError('')
  context.store.setNotice('')
  return token
}

function finishComparison(context: SelectionOperationContext, token: number): void {
  if (context.control.comparingOperation.current !== token) return
  context.control.comparingOperation.current = null
  if (isSelectionAlive(context)) context.store.setComparing(false)
}

async function compareSelectionFiles(context: SelectionOperationContext, files: File[]): Promise<void> {
  if (files.length === 0) return
  const token = beginComparison(context)
  try {
    const compared = await compareLocalFiles(context.base, files)
    if (!isComparisonActive(context, token)) return
    context.store.setManifest(compared.manifest)
    applySelectionResult(context, compared.result, null)
    context.store.setNotice(`已比对 ${compared.manifest.length} 个本机文件，比对不会上传文件。`)
  } catch (problem) {
    if (isComparisonActive(context, token)) {
      context.store.setError(errorText(problem, '目录比对失败，请稍后重试'))
    }
  } finally {
    finishComparison(context, token)
  }
}

function canStartUpload(context: SelectionOperationContext): boolean {
  return (
    isSelectionAlive(context) &&
    context.control.uploadingOperation.current === null &&
    context.control.comparingOperation.current === null
  )
}

function beginUpload(context: SelectionOperationContext): number {
  const token = (context.control.sequence.current += 1)
  context.control.uploadingOperation.current = token
  context.store.setUploading(true)
  context.store.setError('')
  context.store.setNotice('')
  return token
}

function finishUpload(context: SelectionOperationContext, token: number): void {
  if (context.control.uploadingOperation.current !== token) return
  context.control.uploadingOperation.current = null
  if (isSelectionAlive(context)) context.store.setUploading(false)
}

async function reportUploadFailure(
  context: SelectionOperationContext,
  token: number,
  problem: unknown,
): Promise<void> {
  if (!isUploadActive(context, token)) return
  context.store.setError(errorText(problem, '素材上传失败，请稍后重试'))
  if (isUploadActive(context, token)) await context.onItemsChanged().catch(() => undefined)
}

async function uploadSelectionFiles(context: SelectionOperationContext): Promise<void> {
  if (!canStartUpload(context)) return
  const { store } = context
  const plan: PlanResult = buildUploadPlan({
    comparison: store.comparison,
    manifest: store.manifest,
    selected: store.selected,
    categories: store.categories,
    bookId: store.bookId,
  })
  if (!plan.ok) {
    store.setError(plan.error)
    return
  }
  const token = beginUpload(context)
  try {
    const outcome = await performUpload({
      base: context.base,
      plan: plan.value,
      purpose: store.purpose,
      manifest: store.manifest,
      onItemsChanged: context.onItemsChanged,
      isCurrent: () => isUploadActive(context, token),
    })
    if (!outcome || !isUploadActive(context, token)) return
    applySelectionResult(context, outcome.result, null)
    store.setNotice(`已上传 ${outcome.uploaded} 个，复用 ${outcome.reused} 个；未勾选的文件没有上传。`)
  } catch (problem) {
    await reportUploadFailure(context, token, problem)
  } finally {
    finishUpload(context, token)
  }
}

export function useLocalSelection(base: string, onItemsChanged: () => Promise<void>) {
  const store = useSelectionState()
  const control = useSelectionControl(base, store.resetForBase)
  const context: SelectionOperationContext = { base, control, store, onItemsChanged }

  async function chooseFiles(files: File[]): Promise<void> {
    await compareSelectionFiles(context, files)
  }

  async function uploadSelected(): Promise<void> {
    await uploadSelectionFiles(context)
  }

  return {
    manifest: store.manifest,
    comparison: store.comparison,
    selected: store.selected,
    categories: store.categories,
    comparing: store.comparing,
    purpose: store.purpose,
    setPurpose: store.setPurpose,
    bookId: store.bookId,
    setBookId: store.setBookId,
    uploading: store.uploading,
    error: store.error,
    notice: store.notice,
    setError: store.setError,
    setNotice: store.setNotice,
    clearFiles: () => {
      store.setManifest([])
      store.setComparison(null)
      store.setSelected(new Set())
      store.setCategories({})
      store.setError('')
      store.setNotice('')
    },
    chooseFiles,
    uploadSelected,
    toggle: (path: string) => store.setSelected((previous) => toggleInSet(previous, path)),
    setCategory: (path: string, value: string) =>
      store.setCategories((previous) => ({ ...previous, [path]: value })),
  }
}
