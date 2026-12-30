import { useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation.js'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import { startTaskCreation } from '../../../../../../lib/narration-create-intent.ts'
import type { EditorContext } from './use-editor-core.ts'
import type { NarrationDataState } from './use-narration-data.ts'

import type { Draft } from './draft-navigation.ts'
import { useDraftExit } from './use-draft-exit.ts'

type Kind = NarrationForm['kind']

// 不把新稿写入已有任务的备份。
export function useNewDrafts(context: EditorContext, reset: () => void) {
  const drafts = useRef(new Map<Kind, Draft>())
  const { form, promptsState, currentTask } = context
  const beforeProjectChange = useDraftExit(context, drafts)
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
    // 切回其他类型的暂存稿仍是原意图。再次点击当前类型的「新建」才另起一单。
    if (!draft || (!currentTask && form.kind === kind)) {
      try {
        startTaskCreation(context, kind)
      } catch {
        context.setNotice({ tone: 'error', text: '无法开启新稿，请核对账号和浏览器存储。' })
        return
      }
    }
    drafts.current.delete(kind)
    reset()
    context.setForm((previous) => draft?.form ?? { ...previous, kind })
    restoring.current = draft
    document.getElementById('jm-script')?.focus()
  }
  return {
    startNew,
    beforeProjectChange,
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
