'use client'

import { useRef, useState } from 'react'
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
  type UploadOutcome,
} from './local-selection-model.ts'

function useFileSelection(base: string) {
  const [manifest, setManifest] = useState<SelectedLocalFile[]>([])
  const [comparison, setComparison] = useState<LibraryComparison | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [categories, setCategories] = useState<Record<string, string>>({})
  const [comparing, setComparing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const sequence = useRef(0)

  function applyResult(result: LibraryComparison, keep: Set<string> | null): void {
    setComparison(result)
    setSelected(keep ?? initialSelection(result.files))
    setCategories((previous) => fillCategories(previous, result.files))
  }

  async function chooseFiles(files: File[]): Promise<void> {
    if (files.length === 0) return
    const token = ++sequence.current
    setComparing(true)
    setError('')
    setNotice('')
    try {
      const compared = await compareLocalFiles(base, files)
      if (token !== sequence.current) return
      setManifest(compared.manifest)
      applyResult(compared.result, null)
      setNotice(`已比对 ${compared.manifest.length} 个本机文件，比对不会上传文件。`)
    } catch (problem) {
      if (token === sequence.current) setError(errorText(problem, '目录比对失败，请稍后重试'))
    } finally {
      if (token === sequence.current) setComparing(false)
    }
  }

  return {
    manifest,
    comparison,
    selected,
    categories,
    comparing,
    error,
    notice,
    setError,
    setNotice,
    applyResult,
    chooseFiles,
    toggle: (path: string) => setSelected((previous) => toggleInSet(previous, path)),
    setCategory: (path: string, value: string) =>
      setCategories((previous) => ({ ...previous, [path]: value })),
  }
}

type FileSelection = ReturnType<typeof useFileSelection>

function useUploadState(base: string, files: FileSelection, onItemsChanged: () => Promise<void>) {
  const [purpose, setPurpose] = useState('footage')
  const [bookId, setBookId] = useState('')
  const [uploading, setUploading] = useState(false)

  async function uploadSelected(): Promise<void> {
    const plan: PlanResult = buildUploadPlan({
      comparison: files.comparison,
      manifest: files.manifest,
      selected: files.selected,
      categories: files.categories,
      bookId,
    })
    if (!plan.ok) {
      files.setError(plan.error)
      return
    }
    setUploading(true)
    files.setError('')
    files.setNotice('')
    try {
      const outcome: UploadOutcome = await performUpload(
        base,
        plan.value,
        purpose,
        files.manifest,
        onItemsChanged,
      )
      files.applyResult(outcome.result, null)
      files.setNotice(`已上传 ${outcome.uploaded} 个，复用 ${outcome.reused} 个；未勾选的文件没有上传。`)
    } catch (problem) {
      files.setError(errorText(problem, '素材上传失败，请稍后重试'))
      await onItemsChanged().catch(() => undefined)
    } finally {
      setUploading(false)
    }
  }

  return { purpose, setPurpose, bookId, setBookId, uploading, uploadSelected }
}

export function useLocalSelection(base: string, onItemsChanged: () => Promise<void>) {
  const files = useFileSelection(base)
  const upload = useUploadState(base, files, onItemsChanged)
  return { ...files, ...upload }
}
