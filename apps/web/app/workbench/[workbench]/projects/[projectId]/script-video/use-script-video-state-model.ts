'use client'

import {
  ScriptVideoApiError,
  fetchScriptArchive,
  fetchScriptCopy,
  fetchScriptCopies,
  fetchScriptExamples,
  fetchScriptProfiles,
  scriptVideoErrorText,
} from '../../../../../../lib/script-video-client.ts'
import { draftOfDetail, uniqueVideoProfiles } from '../../../../../../lib/script-video-model.ts'
import type { ScriptVideoDraft } from '../../../../../../lib/script-video-model.ts'
import type {
  ScriptArchive,
  ScriptCopyDetail,
  ScriptCopySummary,
  ScriptDownloadGrant,
  ScriptExampleDetail,
  ScriptExampleSummary,
  ScriptGraph,
  ScriptModelProfile,
  ScriptRenderView,
  ScriptRowSetting,
  ScriptSettings,
  ScriptVideoQuality,
} from '../../../../../../lib/script-video-types.ts'

type ScriptVideoActionStatus = {
  state: 'idle' | 'running' | 'succeeded' | 'failed'
  code: string
  label: string
}

export type ScriptVideoState = {
  examples: ScriptExampleSummary[]
  selectedExampleId: string | null
  exampleDetail: ScriptExampleDetail | null
  exampleLoading: boolean
  copies: ScriptCopySummary[]
  selectedCopyId: string | null
  detail: ScriptCopyDetail | null
  draft: ScriptVideoDraft | null
  previewGraph: ScriptGraph | null
  previewIsDraft: boolean
  storyboardProfiles: ScriptModelProfile[]
  videoProfiles: ScriptModelProfile[]
  renders: ScriptRenderView[]
  archives: Record<string, ScriptArchive>
  grants: Record<string, ScriptDownloadGrant>
  loading: boolean
  activeBoard?: { requestKey: string; version: number; copyId: string } | null
  busy: string | null
  loadError: string | null
  error: string | null
  errorCode: string | null
  notice: string | null
  actionStatus: ScriptVideoActionStatus
}

export type ScriptVideoPatch = (
  changes: Partial<ScriptVideoState> | ((previous: ScriptVideoState) => ScriptVideoState),
) => void

export type ScriptVideoOperationOutcome<T> =
  | { ok: true; value: T; notice: string; current: boolean }
  | { ok: false; code: string; message: string; current: boolean }

export type ScriptVideoOperationContext = {
  isActive: () => boolean
  patch: ScriptVideoPatch
  read: () => ScriptVideoState
}

export type ScriptVideoOperationInput<T> = {
  label: string
  fallback: string
  task: (context: ScriptVideoOperationContext) => Promise<{ notice: string; value: T }>
}

export type ScriptVideoStateController = {
  state: ScriptVideoState
  patch: ScriptVideoPatch
  base: string
  read: () => ScriptVideoState
  currentScope: () => number
  isScopeCurrent: (scope: number) => boolean
  run: <T>(input: ScriptVideoOperationInput<T>) => Promise<ScriptVideoOperationOutcome<T>>
  load: () => Promise<void>
  selectExample: (exampleId: string) => Promise<void>
  selectCopy: (copyId: string) => Promise<void>
  refreshCopy: () => Promise<void>
  setName: (name: string) => void
  setScriptsText: (scriptsText: string) => void
  setSettings: (changes: Partial<ScriptSettings>) => void
  setRowSetting: (index: number, changes: ScriptRowSetting) => void
  setQuality: (quality: ScriptVideoQuality) => void
}

const IDLE_STATUS: ScriptVideoActionStatus = { state: 'idle', code: '', label: '' }

export function initialScriptVideoState(): ScriptVideoState {
  return {
    examples: [],
    selectedExampleId: null,
    exampleDetail: null,
    exampleLoading: false,
    copies: [],
    selectedCopyId: null,
    detail: null,
    draft: null,
    previewGraph: null,
    previewIsDraft: false,
    storyboardProfiles: [],
    videoProfiles: [],
    renders: [],
    archives: {},
    grants: {},
    loading: true,
    busy: null,
    loadError: null,
    error: null,
    errorCode: null,
    notice: null,
    actionStatus: IDLE_STATUS,
  }
}

function mergeCopySummary(
  copies: readonly ScriptCopySummary[],
  copy: ScriptCopySummary,
): ScriptCopySummary[] {
  const rest = copies.filter((entry) => entry.copyId !== copy.copyId)
  return [copy, ...rest]
}

export function detailChangesOf(detail: ScriptCopyDetail): Partial<ScriptVideoState> {
  return {
    detail,
    draft: draftOfDetail(detail),
    previewGraph: detail.preview,
    previewIsDraft: false,
    renders: detail.renders,
  }
}

export async function loadArchivesFor(
  base: string,
  copyId: string,
  renders: readonly ScriptRenderView[],
): Promise<Record<string, ScriptArchive>> {
  const entries = await Promise.all(
    renders
      .filter((render) => render.archiveId !== null)
      .map(async (render) => {
        try {
          return [render.renderId, await fetchScriptArchive(base, copyId, render.renderId)] as const
        } catch {
          return undefined
        }
      }),
  )
  const archives: Record<string, ScriptArchive> = {}
  for (const entry of entries) {
    if (entry) archives[entry[0]] = entry[1]
  }
  return archives
}

export async function fetchInitialResources(base: string) {
  const [examples, copies, storyboardProfiles, media, videos] = await Promise.all([
    fetchScriptExamples(base),
    fetchScriptCopies(base),
    fetchScriptProfiles(base, 'script.storyboard').catch(() => []),
    fetchScriptProfiles(base, 'media.generate').catch(() => []),
    fetchScriptProfiles(base, 'video.generate').catch(() => []),
  ])
  return { examples, copies, storyboardProfiles, videoProfiles: uniqueVideoProfiles([...media, ...videos]) }
}

export async function fetchCopyBundle(base: string, copyId: string) {
  const detail = await fetchScriptCopy(base, copyId)
  const archives = await loadArchivesFor(base, copyId, detail.renders)
  return { detail, archives }
}

export function draftSettingsPatch(
  previous: ScriptVideoDraft,
  changes: Partial<ScriptSettings>,
): ScriptVideoDraft {
  return { ...previous, settings: { ...previous.settings, ...changes } }
}

export function draftRowSettingsPatch(
  previous: ScriptVideoDraft,
  index: number,
  patch: ScriptRowSetting,
): ScriptVideoDraft {
  const rowSettings = previous.rowSettings.map((entry) => ({ ...entry }))
  const current = rowSettings[index]
  rowSettings[index] = current ? { ...current, ...patch } : { ...patch }
  return { ...previous, rowSettings }
}

export function upsertCopySummary(
  copies: readonly ScriptCopySummary[],
  copy: ScriptCopySummary,
): ScriptCopySummary[] {
  return mergeCopySummary(copies, copy)
}

export function scriptVideoErrorMessage(cause: unknown, fallback: string): string {
  return scriptVideoErrorText(cause, fallback)
}

export function scriptVideoErrorCode(cause: unknown): string {
  return cause instanceof ScriptVideoApiError ? cause.code : ''
}
