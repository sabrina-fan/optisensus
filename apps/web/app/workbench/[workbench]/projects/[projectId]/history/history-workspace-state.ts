'use client'

import type { Dispatch, SetStateAction } from 'react'
import {
  HISTORY_RETENTION_DAYS,
  historyDigestVerificationText,
  historyExpiryLabel,
  type HistoryAccessGrant,
} from '../../../../../../lib/project-history-model.ts'
import type {
  ProjectHistoryDetail,
  ProjectHistoryDigestVerification,
  ProjectHistoryEntry,
  ProjectHistoryList,
} from '../../../../../../lib/project-history-types.ts'
import type { HistoryActionGate, HistoryActionLease } from './history-action-gate.ts'

export type HistoryQuery = {
  query: string
  version: number | null
  deleted: boolean
  offset: number
}

export type RestoreSummary = {
  historyId: string
  verification: ProjectHistoryDigestVerification | null
  text: string
}

export type HistoryState = {
  query: HistoryQuery
  list: ProjectHistoryList | null
  detail: ProjectHistoryDetail | null
  selectedId: string | null
  accessByHistory: Record<string, HistoryAccessGrant | undefined>
  loadingList: boolean
  loadingDetail: boolean
  busy: string | null
  error: string | null
  notice: string | null
  deleteTarget: ProjectHistoryEntry | null
  restoreSummary: RestoreSummary | null
  setQuery: Dispatch<SetStateAction<HistoryQuery>>
  setList: Dispatch<SetStateAction<ProjectHistoryList | null>>
  setDetail: Dispatch<SetStateAction<ProjectHistoryDetail | null>>
  setSelectedId: Dispatch<SetStateAction<string | null>>
  setAccessByHistory: Dispatch<SetStateAction<Record<string, HistoryAccessGrant | undefined>>>
  setLoadingList: Dispatch<SetStateAction<boolean>>
  setLoadingDetail: Dispatch<SetStateAction<boolean>>
  setBusy: Dispatch<SetStateAction<string | null>>
  setError: Dispatch<SetStateAction<string | null>>
  setNotice: Dispatch<SetStateAction<string | null>>
  setDeleteTarget: Dispatch<SetStateAction<ProjectHistoryEntry | null>>
  setRestoreSummary: Dispatch<SetStateAction<RestoreSummary | null>>
}

export function initialQuery(): HistoryQuery {
  return { query: '', version: null, deleted: false, offset: 0 }
}

export function deletedNotice(expiresAt: string): string {
  return `已移入回收区并撤销旧访问链接，${historyExpiryLabel(expiresAt)}（保留 ${HISTORY_RETENTION_DAYS} 天）。`
}

export function restoreSummaryOf(
  historyId: string,
  verification: ProjectHistoryDigestVerification | null,
): RestoreSummary | null {
  if (!verification) return null
  return { historyId, verification, text: historyDigestVerificationText(verification) }
}

export function beginAction(
  gate: HistoryActionGate,
  state: HistoryState,
  label: string,
): HistoryActionLease | null {
  const lease = gate.begin(label)
  if (!lease) return null
  state.setBusy(lease.label)
  state.setError(null)
  state.setNotice(null)
  return lease
}
