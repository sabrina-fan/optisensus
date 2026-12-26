'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  fetchScriptCopies,
  fetchScriptCopy,
  fetchScriptExample,
  fetchScriptExamples,
  fetchScriptProfiles,
  fetchScriptArchive,
  scriptVideoErrorText,
} from '../../../../../../lib/script-video-client.ts'
import { draftOfDetail } from '../../../../../../lib/script-video-model.ts'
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
import type { ScriptVideoDraft } from '../../../../../../lib/script-video-model.ts'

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

const IDLE_STATUS: ScriptVideoActionStatus = { state: 'idle', code: '', label: '' }

const initialScriptVideoState: ScriptVideoState = {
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

async function loadArchivesFor(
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

async function fetchInitialResources(base: string) {
  const [examples, copies, storyboardProfiles, videoProfiles] = await Promise.all([
    fetchScriptExamples(base),
    fetchScriptCopies(base),
    fetchScriptProfiles(base, 'script.storyboard').catch(() => []),
    fetchScriptProfiles(base, 'media.generate').catch(() => []),
  ])
  return { examples, copies, storyboardProfiles, videoProfiles }
}

async function fetchCopyBundle(base: string, copyId: string) {
  const detail = await fetchScriptCopy(base, copyId)
  const archives = await loadArchivesFor(base, copyId, detail.renders)
  return { detail, archives }
}

function draftSettingsPatch(previous: ScriptVideoDraft, changes: Partial<ScriptSettings>): ScriptVideoDraft {
  return { ...previous, settings: { ...previous.settings, ...changes } }
}

function draftRowSettingsPatch(
  previous: ScriptVideoDraft,
  index: number,
  patch: ScriptRowSetting,
): ScriptVideoDraft {
  const rowSettings = previous.rowSettings.map((entry) => ({ ...entry }))
  const current = rowSettings[index]
  rowSettings[index] = current ? { ...current, ...patch } : { ...patch }
  return { ...previous, rowSettings }
}

export type ScriptVideoStateController = {
  state: ScriptVideoState
  patch: ScriptVideoPatch
  base: string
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

function useScriptVideoLoader(base: string, patch: ScriptVideoPatch, selectedCopyId: string | null) {
  const load = useCallback(async () => {
    patch({ loading: true, loadError: null })
    try {
      const resources = await fetchInitialResources(base)
      const firstExample = resources.examples[0]?.exampleId ?? null
      const firstCopy = resources.copies[0]?.copyId ?? null
      patch({ ...resources, selectedExampleId: firstExample, selectedCopyId: firstCopy, exampleDetail: null })
      if (firstExample) {
        patch({ exampleDetail: await fetchScriptExample(base, firstExample) })
      }
      if (firstCopy) {
        const bundle = await fetchCopyBundle(base, firstCopy)
        patch({ ...detailChangesOf(bundle.detail), archives: bundle.archives, grants: {} })
      }
      patch({ loading: false })
    } catch (cause) {
      patch({ loading: false, loadError: scriptVideoErrorText(cause, '脚本视频加载失败') })
    }
  }, [base, patch])

  const refreshCopy = useCallback(async () => {
    if (!selectedCopyId) return
    patch({ busy: 'refresh', error: null, errorCode: null, notice: null })
    try {
      const bundle = await fetchCopyBundle(base, selectedCopyId)
      patch({
        ...detailChangesOf(bundle.detail),
        archives: bundle.archives,
        busy: null,
        notice: `已刷新副本到 v${bundle.detail.copy.latestVersion}`,
      })
    } catch (cause) {
      patch({
        busy: null,
        error: scriptVideoErrorText(cause, '刷新脚本副本失败'),
        errorCode: '',
      })
    }
  }, [base, patch, selectedCopyId])

  return { load, refreshCopy }
}

function useScriptVideoSelectors(base: string, patch: ScriptVideoPatch) {
  const selectExample = useCallback(
    async (exampleId: string) => {
      patch({ selectedExampleId: exampleId, exampleDetail: null, exampleLoading: true, error: null })
      try {
        patch({ exampleDetail: await fetchScriptExample(base, exampleId), exampleLoading: false })
      } catch (cause) {
        patch({
          exampleLoading: false,
          error: scriptVideoErrorText(cause, '示例详情加载失败'),
          errorCode: '',
        })
      }
    },
    [base, patch],
  )

  const selectCopy = useCallback(
    async (copyId: string) => {
      patch({
        selectedCopyId: copyId,
        detail: null,
        draft: null,
        previewGraph: null,
        archives: {},
        grants: {},
        error: null,
        errorCode: null,
        notice: null,
      })
      try {
        const bundle = await fetchCopyBundle(base, copyId)
        patch({ ...detailChangesOf(bundle.detail), archives: bundle.archives })
      } catch (cause) {
        patch({ error: scriptVideoErrorText(cause, '脚本副本加载失败'), errorCode: '' })
      }
    },
    [base, patch],
  )

  return { selectExample, selectCopy }
}

function useScriptVideoDraftActions(patch: ScriptVideoPatch) {
  const setName = useCallback(
    (name: string) => {
      patch((previous) => (previous.draft ? { ...previous, draft: { ...previous.draft, name } } : previous))
    },
    [patch],
  )

  const setScriptsText = useCallback(
    (scriptsText: string) => {
      patch((previous) =>
        previous.draft
          ? {
              ...previous,
              draft: { ...previous.draft, scriptsText, rowSettings: [] },
              previewGraph: null,
              previewIsDraft: false,
            }
          : previous,
      )
    },
    [patch],
  )

  const setSettings = useCallback(
    (changes: Partial<ScriptSettings>) => {
      patch((previous) =>
        previous.draft ? { ...previous, draft: draftSettingsPatch(previous.draft, changes) } : previous,
      )
    },
    [patch],
  )

  const setRowSetting = useCallback(
    (index: number, changes: ScriptRowSetting) => {
      patch((previous) =>
        previous.draft
          ? { ...previous, draft: draftRowSettingsPatch(previous.draft, index, changes) }
          : previous,
      )
    },
    [patch],
  )

  const setQuality = useCallback(
    (videoQuality: ScriptVideoQuality) => {
      setSettings({ videoQuality })
    },
    [setSettings],
  )

  return { setName, setScriptsText, setSettings, setRowSetting, setQuality }
}

export function useScriptVideoState(base: string): ScriptVideoStateController {
  const [state, setState] = useState<ScriptVideoState>(initialScriptVideoState)
  const patch = useCallback<ScriptVideoPatch>((changes) => {
    setState((previous) => (typeof changes === 'function' ? changes(previous) : { ...previous, ...changes }))
  }, [])
  const { load, refreshCopy } = useScriptVideoLoader(base, patch, state.selectedCopyId)
  const { selectExample, selectCopy } = useScriptVideoSelectors(base, patch)
  const draftActions = useScriptVideoDraftActions(patch)

  useEffect(() => {
    void load()
  }, [load])

  return { state, patch, base, load, refreshCopy, selectExample, selectCopy, ...draftActions }
}

export function upsertCopySummary(
  copies: readonly ScriptCopySummary[],
  copy: ScriptCopySummary,
): ScriptCopySummary[] {
  return mergeCopySummary(copies, copy)
}

export { loadArchivesFor }
