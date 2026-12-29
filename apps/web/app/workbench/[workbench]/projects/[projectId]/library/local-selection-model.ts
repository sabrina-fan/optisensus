import {
  buildLocalManifest,
  compareLibraryFiles,
  uploadLibraryFile,
} from '../../../../../../lib/library-client.ts'
import { guessCategory } from '../../../../../../lib/library-format.ts'
import type {
  ComparisonFile,
  LibraryComparison,
  SelectedLocalFile,
} from '../../../../../../lib/library-types.ts'

type UploadPlan = {
  bookId: string | null
  rows: { local: SelectedLocalFile; category: string }[]
}

export type PlanResult = { ok: true; value: UploadPlan } | { ok: false; error: string }

type UploadOutcome = {
  uploaded: number
  reused: number
  result: LibraryComparison
}

export function fillCategories(
  current: Readonly<Record<string, string>>,
  files: readonly ComparisonFile[],
): Record<string, string> {
  const next = { ...current }
  for (const file of files) {
    if (file.uploadRequired && next[file.relativePath] === undefined) {
      next[file.relativePath] = guessCategory(file.relativePath)
    }
  }
  return next
}

export function initialSelection(files: readonly ComparisonFile[]): Set<string> {
  return new Set(files.filter((file) => file.uploadRequired).map((file) => file.relativePath))
}

export function toggleInSet(current: ReadonlySet<string>, path: string): Set<string> {
  const next = new Set(current)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  return next
}

export function selectedCountOf(comparison: LibraryComparison | null, selected: ReadonlySet<string>): number {
  if (!comparison) return 0
  return comparison.files.filter((file) => file.uploadRequired && selected.has(file.relativePath)).length
}

export async function compareLocalFiles(
  base: string,
  files: readonly File[],
): Promise<{ manifest: SelectedLocalFile[]; result: LibraryComparison }> {
  const manifest = await buildLocalManifest(files)
  const result = await compareLibraryFiles(base, manifest)
  return { manifest, result }
}

function parseUploadBookId(raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { ok: true, value: null }
  if (!/^[0-9a-f]{16}$/u.test(trimmed)) {
    return { ok: false, error: '关联图书应为 16 位小写十六进制编号' }
  }
  return { ok: true, value: trimmed }
}

type PlanInput = {
  comparison: LibraryComparison | null
  manifest: readonly SelectedLocalFile[]
  selected: ReadonlySet<string>
  categories: Readonly<Record<string, string>>
  bookId: string
}

export function buildUploadPlan(input: PlanInput): PlanResult {
  const parsedBook = parseUploadBookId(input.bookId)
  if (!parsedBook.ok) return parsedBook
  if (!input.comparison) return { ok: false, error: '请先选择本机文件或文件夹并完成比对' }
  const wanted = input.comparison.files.filter(
    (file) => file.uploadRequired && input.selected.has(file.relativePath),
  )
  if (wanted.length === 0) return { ok: false, error: '请先勾选至少一个新增或变更文件' }
  const byPath = new Map(input.manifest.map((entry) => [entry.relativePath, entry]))
  const rows: UploadPlan['rows'] = []
  for (const file of wanted) {
    const local = byPath.get(file.relativePath)
    if (!local) return { ok: false, error: '本机文件列表已变化，请重新选择目录' }
    rows.push({ local, category: input.categories[file.relativePath] ?? 'hook' })
  }
  return { ok: true, value: { bookId: parsedBook.value, rows } }
}

type UploadRequest = {
  base: string
  plan: UploadPlan
  purpose: string
  manifest: readonly SelectedLocalFile[]
  onItemsChanged: () => Promise<void>
  isCurrent: () => boolean
}

export async function performUpload(request: UploadRequest): Promise<UploadOutcome | null> {
  const { base, plan, purpose, manifest, onItemsChanged, isCurrent } = request
  let uploaded = 0
  let reused = 0
  for (const row of plan.rows) {
    if (!isCurrent()) return null
    const result = await uploadLibraryFile(base, {
      file: row.local,
      category: row.category,
      purpose,
      bookId: plan.bookId,
    })
    if (result.uploaded) uploaded += 1
    else reused += 1
  }
  if (!isCurrent()) return null
  await onItemsChanged()
  if (!isCurrent()) return null
  const result = await compareLibraryFiles(base, manifest)
  return { uploaded, reused, result }
}

export function errorText(problem: unknown, fallback: string): string {
  return problem instanceof Error ? problem.message : fallback
}
