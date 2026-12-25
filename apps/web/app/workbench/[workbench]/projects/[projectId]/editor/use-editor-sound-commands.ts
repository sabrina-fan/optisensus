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
import type { SoundState } from '../../../../../../lib/sound-types.ts'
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
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
  draft: SoundDraft
  editorRevision: number
  sound: SoundState | null
  resetDraft: (next: SoundDraft) => void
}) {
  const { setBusy, setError, setNotice } = activity
  return useCallback(async (): Promise<boolean> => {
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
  }, [base, docs, draft, editorRevision, resetDraft, setBusy, setError, setNotice, sound])
}

function useSoundExportLatest({
  base,
  docs,
  activity,
  sound,
  selection,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
  sound: SoundState | null
  selection: SelectionApi
}) {
  const { setBusy, setError, setNotice } = activity
  const { compareTouched, setComparison, setLeftExportId, setRightExportId, setSelectedExportId } = selection
  return useCallback(async (): Promise<boolean> => {
    if (!sound || sound.currentRevision === null) {
      setError('请先保存音效修订后再导出。')
      return false
    }
    setBusy('export')
    setError(null)
    setNotice(null)
    try {
      const exported = await exportSoundRevision(base, sound.currentRevision)
      docs.setSound(withExport(sound, exported))
      setSelectedExportId(exported.id)
      if (!compareTouched.current) {
        const next = defaultCompareIds([...sound.exports, exported])
        setLeftExportId(next.left)
        setRightExportId(next.right)
      }
      setComparison(null)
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
  }, [
    base,
    docs,
    compareTouched,
    setComparison,
    setLeftExportId,
    setRightExportId,
    setSelectedExportId,
    setBusy,
    setError,
    setNotice,
    sound,
  ])
}

function useSoundVerify({
  base,
  docs,
  activity,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
}) {
  const { setBusy, setError, setNotice } = activity
  return useCallback(
    async (exportId: string) => {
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
    },
    [base, docs, setBusy, setError, setNotice],
  )
}

function useSoundCompare({
  base,
  activity,
  selection,
}: {
  base: string
  activity: ActivityApi
  selection: SelectionApi
}) {
  const { setBusy, setError, setNotice } = activity
  const { leftExportId, rightExportId, setComparison } = selection
  return useCallback(async () => {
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
  }, [base, leftExportId, rightExportId, setComparison, setBusy, setError, setNotice])
}

function useSoundReload({
  base,
  docs,
  activity,
}: {
  base: string
  docs: DocumentsApi
  activity: ActivityApi
}) {
  const { setBusy, setError, setNotice } = activity
  return useCallback(async () => {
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
  }, [base, docs, setBusy, setError, setNotice])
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
  const save = useSoundSave({ base, docs, activity, draft, editorRevision, sound, resetDraft })
  const exportLatest = useSoundExportLatest({ base, docs, activity, sound, selection })
  const verify = useSoundVerify({ base, docs, activity })
  const compare = useSoundCompare({ base, activity, selection })
  const reload = useSoundReload({ base, docs, activity })
  return { save, exportLatest, verify, compare, reload }
}
