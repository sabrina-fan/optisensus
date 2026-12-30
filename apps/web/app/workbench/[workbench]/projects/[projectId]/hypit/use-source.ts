'use client'

import { useEffect, useRef, useState } from 'react'
import type { Project } from '../../../../../../lib/hypit.ts'
import { isPendingTask, type DraftController } from './use-draft.ts'
import { resolveReplacement, type SourceReplacement } from './hypit-client.ts'

function replacementMessage(replacement: SourceReplacement): { running: string; done: string } {
  if (replacement.kind === 'file') return { running: '正在上传原片', done: '已导入原片' }
  if (replacement.kind === 'link') return { running: '正在导入链接原片', done: '已导入原片' }
  if (replacement.kind === 'personal') return { running: '正在复制个人素材', done: '已复制个人视频' }
  return { running: '正在选择项目视频', done: '已选择项目视频' }
}

export function useSource(project: Project, state: DraftController) {
  const { draft, items, patch, action, reload, show } = state
  const [pendingReplace, setPendingReplace] = useState<SourceReplacement | null>(null)
  const pendingReplaceRef = useRef<SourceReplacement | null>(null)

  function updatePending(replacement: SourceReplacement | null) {
    pendingReplaceRef.current = replacement
    setPendingReplace(replacement)
  }

  useEffect(() => {
    updatePending(null)
  }, [project.projectId, project.storageKey, project.workspaceId])

  function replaceSource(replacement: SourceReplacement) {
    const messages = replacementMessage(replacement)
    return action(messages.running, async (operation) => {
      const resolved = await resolveReplacement(project, replacement, items)
      if (!operation.isActive()) return
      operation.patch({ source: resolved.source, plan: null, task: null, run: '' })
      if (resolved.refresh) await reload(operation.isActive)
      operation.show(messages.done)
    })
  }

  function requestSource(replacement: SourceReplacement): Promise<void> {
    if (state.isBusy() || pendingReplaceRef.current || isPendingTask(draft)) return Promise.resolve()
    if (!draft.plan) return replaceSource(replacement).then(() => undefined)
    updatePending(replacement)
    return Promise.resolve()
  }

  function confirmReplace(): Promise<void> {
    const replacement = pendingReplaceRef.current
    updatePending(null)
    return replacement ? replaceSource(replacement).then(() => undefined) : Promise.resolve()
  }

  function removeSource() {
    patch({ source: null, brief: '', plan: null, task: null, run: '' })
    show('已移除参考视频，返回案例')
  }

  return {
    pendingReplace,
    requestSource,
    confirmReplace,
    cancelReplace: () => updatePending(null),
    removeSource,
  }
}
