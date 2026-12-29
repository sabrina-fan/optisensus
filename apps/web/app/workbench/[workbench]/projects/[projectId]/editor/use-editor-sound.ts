'use client'

import type { SoundExternalDraft } from '../../../../../../lib/sound-draft-types.ts'
import { useEffect, useRef } from 'react'
import { draftFromPlan } from '../../../../../../lib/sound-model.ts'
import type { SoundState } from '../../../../../../lib/sound-types.ts'
import { useSoundCommands } from './use-editor-sound-commands.ts'
import {
  useSoundActivity,
  useSoundDocuments,
  useSoundDraft,
  useSoundSelection,
  type ActivityApi,
  type DocumentsApi,
  type SelectionApi,
} from './use-editor-sound-state.ts'

function editorSoundStateOf(input: {
  docs: DocumentsApi
  activity: ActivityApi
  draftApi: ReturnType<typeof useSoundDraft>
  selection: SelectionApi
  commands: ReturnType<typeof useSoundCommands>
  sound: SoundState | null
}) {
  const { docs, activity, draftApi, selection, commands, sound } = input
  const exports = sound?.exports ?? []
  const selectedExport =
    exports.find((entry) => entry.id === selection.selectedExportId) ?? exports.at(-1) ?? null
  return {
    sound,
    plan: sound?.plan ?? null,
    loading: docs.loading,
    loadError: docs.loadError,
    busy: activity.busy,
    error: activity.error,
    notice: activity.notice,
    draft: draftApi.draft,
    exports,
    selectedExport,
    selectExport: selection.setSelectedExportId,
    leftExportId: selection.leftExportId,
    rightExportId: selection.rightExportId,
    selectCompareLeft: selection.selectCompareLeft,
    selectCompareRight: selection.selectCompareRight,
    comparison: selection.comparison,
    ...draftControls(draftApi, activity),
    save: commands.save,
    exportLatest: commands.exportLatest,
    verify: commands.verify,
    compare: commands.compare,
    reload: commands.reload,
  }
}

export function useEditorSound(base: string, editorRevision: number) {
  const docs = useSoundDocuments(base, editorRevision)
  const activity = useSoundActivity()
  const draftApi = useSoundDraft()
  const selection = useSoundSelection()
  const { sound, resetKey } = docs
  const { reset: resetDraft } = draftApi
  const { reset: resetSelection } = selection
  const soundRef = useRef(sound)
  soundRef.current = sound
  useEffect(() => {
    const current = soundRef.current
    resetDraft(draftFromPlan(current?.plan ?? null))
    resetSelection(current?.exports ?? [])
  }, [resetKey, resetDraft, resetSelection])
  const commands = useSoundCommands({
    base,
    docs,
    activity,
    draft: draftApi.draft,
    editorRevision,
    sound,
    selection,
    resetDraft,
  })
  return editorSoundStateOf({ docs, activity, draftApi, selection, commands, sound })
}

export type EditorSoundState = ReturnType<typeof useEditorSound>

function draftControls(draftApi: ReturnType<typeof useSoundDraft>, activity: ActivityApi) {
  return {
    setProfile: draftApi.setProfile,
    toggleShot: draftApi.toggleShot,
    canUndo: draftApi.restoration.canUndo,
    restore: () => {
      draftApi.restoration.restore()
      activity.setError(null)
      activity.setNotice(
        draftApi.restoration.canUndo
          ? '已撤销还原，草稿已恢复。'
          : '已还原为工程内置音效，配乐不变。可立即撤销。',
      )
    },
    addExternal: draftApi.addExternal,
    setPicking: (busy: boolean) => activity.setBusy(busy ? 'pick' : null),
    applySounds: (entries: SoundExternalDraft[]) => {
      const ids = new Set(entries.map((item) => item.actionId))
      const draft = draftApi.draft
      draftApi.reset({
        ...draft,
        externalSounds: [...draft.externalSounds.filter((item) => !ids.has(item.actionId)), ...entries],
      })
      activity.setError(null)
      activity.setNotice(`已填入 ${entries.length} 个动作音效，保存音效修订后生效。`)
    },
    updateExternal: draftApi.updateExternal,
    removeExternal: draftApi.removeExternal,
  }
}
