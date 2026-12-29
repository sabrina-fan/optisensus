import { useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation.js'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { EditorContext } from './use-editor-core.ts'
import type { NarrationDataState } from './use-narration-data.ts'

type Kind = NarrationForm['kind']
type Draft = Pick<EditorContext['promptsState'], 'wardrobe' | 'shootingMode'> & { form: NarrationForm }

// 尚未取得任务 ID 时只留在当前项目的内存中，不能写入其他任务的备份。
export function useNewDrafts(context: EditorContext, reset: () => void) {
  const drafts = useRef(new Map<Kind, Draft>())
  const { form, promptsState, currentTask } = context
  const restoring = useRef<Draft | undefined>(undefined)
  useEffect(() => {
    const draft = restoring.current
    if (!draft || currentTask) return
    restoring.current = undefined
    promptsState.setWardrobe(draft.wardrobe)
    promptsState.setShootingMode(draft.shootingMode)
  }, [currentTask, promptsState])
  function remember() {
    if (currentTask || !context.canWrite) return
    const { wardrobe, shootingMode } = promptsState
    drafts.current.set(form.kind, { form, wardrobe, shootingMode })
  }
  function startNew(kind: Kind) {
    if (!context.canWrite || context.busy) return
    remember()
    const draft = drafts.current.get(kind)
    drafts.current.delete(kind)
    reset()
    context.setForm((previous) => draft?.form ?? { ...previous, kind })
    restoring.current = draft
    document.getElementById('jm-script')?.focus()
  }
  return {
    startNew,
    openTask(taskId: string) {
      if (context.busy) return
      remember()
      void context.draft.openTask(taskId)
    },
  }
}

export function useStudioEntry(
  data: NarrationDataState,
  openTask: (id: string) => void,
  unavailable: () => void,
) {
  const query = useSearchParams()
  const taskId = query.get('taskId')
  const entered = useRef(false)
  useEffect(() => {
    if (entered.current || data.loading || data.error) return
    entered.current = true
    if (!taskId) return
    if (data.tasks.some((task) => task.id === taskId)) openTask(taskId)
    else unavailable()
  }, [data, openTask, unavailable, taskId])
}
