'use client'

import { useCallback } from 'react'
import {
  compareSoundExports,
  exportSoundRevision,
  fetchSoundState,
  saveSoundRevision,
  verifySoundExport,
} from '../../../../../../lib/sound-client.ts'
import { draftFromPlan, saveSoundPayload } from '../../../../../../lib/sound-model.ts'
import type { SoundDraft } from '../../../../../../lib/sound-draft-types.ts'
import type { SoundExportRecord, SoundState } from '../../../../../../lib/sound-types.ts'
import { useSingleFlight, type SingleFlight } from './use-request-controls.ts'
import {
  defaultCompareIds,
  errorTextOf,
  mergeVerification,
  withExport,
  type ActivityApi,
  type DocumentsApi,
  type SelectionApi,
} from './use-editor-sound-state.ts'

function useSoundSave({
  base,
  docs,
  activity,
  draft,
  editorRevision,
  sound,
  resetDraft,
  singleFlight,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
  draft: SoundDraft
  editorRevision: number
  sound: SoundState | null
  resetDraft: (next: SoundDraft) => void
  singleFlight: SingleFlight
}) {
  const { setBusy, setError, setNotice } = activity
  return useCallback(
    (): Promise<boolean> =>
      singleFlight(async () => {
        if (!sound) return false
        const revision = sound.planEditorRevision ?? sound.editor.revision ?? editorRevision
        setBusy('save')
        setError(null)
        setNotice(null)
        try {
          const next = await saveSoundRevision(
            base,
            saveSoundPayload(sound.currentRevision ?? 0, revision, draft),
          )
          docs.setSound(next)
          resetDraft(draftFromPlan(next.plan ?? null))
          setNotice(`已保存音效修订 ${next.currentRevision ?? ''}，旧修订仍保留。`)
          return true
        } catch (cause) {
          setError(errorTextOf(cause, '音效修订保存失败'))
          return false
        } finally {
          setBusy(null)
        }
      }, false),
    [base, docs, draft, editorRevision, resetDraft, singleFlight, setBusy, setError, setNotice, sound],
  )
}

function recordSoundExport(
  docs: DocumentsApi,
  selection: SelectionApi,
  sound: SoundState,
  exported: SoundExportRecord,
) {
  const { compareTouched, setComparison, setLeftExportId, setRightExportId, setSelectedExportId } = selection
  docs.setSound(withExport(sound, exported))
  setSelectedExportId(exported.id)
  if (!compareTouched.current) {
    const next = defaultCompareIds([...sound.exports, exported])
    setLeftExportId(next.left)
    setRightExportId(next.right)
  }
  setComparison(null)
}

function useSoundExportLatest({
  base,
  docs,
  activity,
  sound,
  selection,
  singleFlight,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
  sound: SoundState | null
  selection: SelectionApi
  singleFlight: SingleFlight
}) {
  const { setBusy, setError, setNotice } = activity
  return useCallback(
    (): Promise<boolean> =>
      singleFlight(async () => {
        if (!sound || sound.currentRevision === null) {
          setError('请先保存音效修订后再导出。')
          return false
        }
        setBusy('export')
        setError(null)
        setNotice(null)
        try {
          const exported = await exportSoundRevision(base, sound.currentRevision)
          recordSoundExport(docs, selection, sound, exported)
          setNotice(
            `已导出混音 ${exported.fileName}，输出校验${exported.result.verification.ok ? '通过' : '未通过'}。`,
          )
          return true
        } catch (cause) {
          setError(errorTextOf(cause, '混音导出失败'))
          return false
        } finally {
          setBusy(null)
        }
      }, false),
    [base, docs, selection, setBusy, setError, setNotice, singleFlight, sound],
  )
}

function useSoundVerify({
  base,
  docs,
  activity,
  singleFlight,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
  singleFlight: SingleFlight
}) {
  const { setBusy, setError, setNotice } = activity
  return useCallback(
    (exportId: string) =>
      singleFlight(async () => {
        setBusy('verify')
        setError(null)
        setNotice(null)
        try {
          const verification = await verifySoundExport(base, exportId)
          docs.setSound((current) => (current ? mergeVerification(current, exportId, verification) : current))
          const passed = Object.values(verification.checks).filter(Boolean).length
          const total = Object.keys(verification.checks).length
          if (verification.ok) setNotice(`复核通过：${passed}/${total} 项一致，输出与存储摘要匹配。`)
          else setError(`复核未通过：${verification.failures.join('、')}`)
          return verification
        } catch (cause) {
          setError(errorTextOf(cause, '混音复核失败'))
          return null
        } finally {
          setBusy(null)
        }
      }, null),
    [base, docs, singleFlight, setBusy, setError, setNotice],
  )
}

function useSoundCompare({
  base,
  activity,
  selection,
  singleFlight,
}: {
  base: string
  activity: ActivityApi
  selection: SelectionApi
  singleFlight: SingleFlight
}) {
  const { setBusy, setError, setNotice } = activity
  const { leftExportId, rightExportId, setComparison } = selection
  return useCallback(
    () =>
      singleFlight(async () => {
        if (leftExportId === '' || rightExportId === '') {
          setError('请选择两版混音导出后再对比。')
          return null
        }
        setBusy('compare')
        setError(null)
        setNotice(null)
        try {
          const result = await compareSoundExports(base, leftExportId, rightExportId)
          setComparison(result)
          setNotice(result.ok ? '两版导出对比完成，核对通过。' : '两版导出对比完成，存在未通过项。')
          return result
        } catch (cause) {
          setError(errorTextOf(cause, '混音对比失败'))
          return null
        } finally {
          setBusy(null)
        }
      }, null),
    [base, leftExportId, rightExportId, singleFlight, setComparison, setBusy, setError, setNotice],
  )
}

function useSoundReload({
  base,
  docs,
  activity,
  singleFlight,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
  singleFlight: SingleFlight
}) {
  const { setBusy, setError, setNotice } = activity
  return useCallback(
    () =>
      singleFlight(async () => {
        setBusy('reload')
        setError(null)
        setNotice(null)
        try {
          const next = await fetchSoundState(base)
          docs.setSound(next)
          docs.bumpReset()
          setNotice('已重新加载动作音效与配乐状态。')
          return true
        } catch (cause) {
          setError(errorTextOf(cause, '动作音效与配乐重新加载失败'))
          return false
        } finally {
          setBusy(null)
        }
      }, false),
    [base, docs, singleFlight, setBusy, setError, setNotice],
  )
}

export function useSoundCommands({
  base,
  docs,
  activity,
  draft,
  editorRevision,
  sound,
  selection,
  resetDraft,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
  draft: SoundDraft
  editorRevision: number
  sound: SoundState | null
  selection: SelectionApi
  resetDraft: (next: SoundDraft) => void
}) {
  const singleFlight = useSingleFlight()
  const save = useSoundSave({
    base,
    docs,
    activity,
    draft,
    editorRevision,
    sound,
    resetDraft,
    singleFlight,
  })
  const exportLatest = useSoundExportLatest({
    base,
    docs,
    activity,
    sound,
    selection,
    singleFlight,
  })
  const verify = useSoundVerify({ base, docs, activity, singleFlight })
  const compare = useSoundCompare({ base, activity, selection, singleFlight })
  const reload = useSoundReload({ base, docs, activity, singleFlight })
  return { save, exportLatest, verify, compare, reload }
}
