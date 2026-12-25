import type {
  DraftAttachmentItem,
  PatchStatus,
  RevisionAction,
  RevisionDiffEntry,
  RevisionDraftState,
} from './edit-revision-types.ts'

export type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const FRAME_MARKER_RE =
  /\[cy-frame seq=[1-9]\d* seconds=(?:0|[1-9]\d{0,4})\.\d{3} version=[A-Za-z0-9._:-]{1,128}\]/gu

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

export function frameMarkerText(sequence: number, savedSeconds: string, versionId: string): string {
  return `[cy-frame seq=${sequence} seconds=${savedSeconds} version=${versionId}]`
}

export function draftStorageKey(workspaceId: string, projectId: string, editId: string): string {
  return `optisensus:cy007:draft:${workspaceId}:${projectId}:${editId}`
}

export function insertMarkerIntoBody(body: string, marker: string): string {
  if (body.includes(marker)) return body
  const trimmed = body.trim()
  return trimmed.length === 0 ? marker : `${trimmed} ${marker}`
}

type MarkerSeed = {
  id: string
  marker: string
  seconds: string
  versionId: string
  fileName: string
}

export function removeMarkerAndRenumber(
  body: string,
  items: readonly MarkerSeed[],
  removeId: string,
): { body: string; items: (MarkerSeed & { sequence: number })[] } {
  const removed = items.find((item) => item.id === removeId)
  if (!removed) {
    return {
      body,
      items: items.map((item, idx) => ({ ...item, sequence: idx + 1 })),
    }
  }
  let nextBody = body.replace(new RegExp(`\\s*${escapeRegExp(removed.marker)}`, 'gu'), '')
  const nextItems = items
    .filter((item) => item.id !== removeId)
    .map((item, idx) => {
      const sequence = idx + 1
      const marker = frameMarkerText(sequence, item.seconds, item.versionId)
      return { ...item, sequence, marker, oldMarker: item.marker }
    })
  const placeholders = nextItems.map((item, idx) => ({
    token: `__CY007_MARKER_${idx}__`,
    oldMarker: item.oldMarker,
    newMarker: item.marker,
  }))
  for (const item of placeholders) nextBody = nextBody.replaceAll(item.oldMarker, item.token)
  for (const item of placeholders) nextBody = nextBody.replaceAll(item.token, item.newMarker)
  const valid = new Set(nextItems.map((item) => item.marker))
  nextBody = nextBody.replace(FRAME_MARKER_RE, (hit) => (valid.has(hit) ? hit : ''))
  return {
    body: nextBody.replace(/\s{2,}/gu, ' ').trim(),
    items: nextItems.map(({ oldMarker: _old, ...rest }) => rest),
  }
}

export function removeDraftAttachment(draft: RevisionDraftState, removeId: string): RevisionDraftState {
  const result = removeMarkerAndRenumber(draft.body, draft.attachments, removeId)
  const byId = new Map(result.items.map((item) => [item.id, item]))
  const attachments: DraftAttachmentItem[] = draft.attachments
    .filter((item) => item.id !== removeId)
    .map((item) => {
      const updated = byId.get(item.id)!
      return { ...item, sequence: updated.sequence, marker: updated.marker }
    })
  return { ...draft, body: result.body, attachments }
}

export function saveDraftState(storage: StorageLike, key: string, state: RevisionDraftState): void {
  storage.setItem(key, JSON.stringify(state))
}

export function loadDraftState(storage: StorageLike, key: string): RevisionDraftState | null {
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    const rec = parsed as Record<string, unknown>
    if (typeof rec.body !== 'string' || !Array.isArray(rec.attachments)) return null
    if (typeof rec.targetRevision !== 'number' || typeof rec.targetFlowVersion !== 'number') return null
    return {
      body: rec.body,
      targetRevision: rec.targetRevision,
      targetFlowVersion: rec.targetFlowVersion,
      attachments: rec.attachments as DraftAttachmentItem[],
    }
  } catch {
    return null
  }
}

export function clearDraftState(storage: StorageLike, key: string): void {
  storage.removeItem(key)
}

export function summarizeDiffEntry(entry: RevisionDiffEntry): string {
  return `${entry.label}：${entry.before} → ${entry.after}`
}

export function revisionActionLabel(action: RevisionAction): string {
  if (action === 'initial') return '初始修订'
  if (action === 'patch_apply') return '应用配方补丁'
  return '撤销恢复'
}

export function patchStatusLabel(status: PatchStatus): string {
  if (status === 'preview') return '预览待审批'
  if (status === 'applied') return '已审批应用'
  if (status === 'rejected') return '已驳回'
  return '已失效'
}

export function shortDigest(value: string | null | undefined): string {
  if (!value) return '—'
  return value.length <= 12 ? value : `${value.slice(0, 8)}…${value.slice(-4)}`
}

export function formatIso(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toISOString().replace('T', ' ').slice(0, 19)
}

export function fixedSecondsOf(raw: string): string {
  const num = Number(raw)
  if (!Number.isFinite(num) || num < 0) return '0.000'
  return num.toFixed(3)
}

type ActiveVideoSource = {
  currentRevision: {
    assetVersionId: string
    renders: readonly { mode: 'preview' | 'final'; outputVersionId: string }[]
  }
}

export function activeVideoVersionOf(data: ActiveVideoSource): string {
  const finalRender = data.currentRevision.renders.find((item) => item.mode === 'final')
  const previewRender = data.currentRevision.renders.find((item) => item.mode === 'preview')
  return finalRender?.outputVersionId ?? previewRender?.outputVersionId ?? data.currentRevision.assetVersionId
}

export type PatchTemplateSelection = { templateId: string; templateVersion: number }

type TemplateSource = {
  currentRevision: { templateId: string; templateVersion: number }
}

export function resolvePatchTemplateSelection(
  data: TemplateSource,
  selection: PatchTemplateSelection | null,
): PatchTemplateSelection {
  if (selection) return selection
  return {
    templateId: data.currentRevision.templateId,
    templateVersion: data.currentRevision.templateVersion,
  }
}
