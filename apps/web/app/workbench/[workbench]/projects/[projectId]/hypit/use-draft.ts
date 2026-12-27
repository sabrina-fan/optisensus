'use client'

import { useEffect, useRef, useState } from 'react'
import {
  catalog,
  defaultVideoSeconds,
  emptyCatalog,
  initial,
  isAbortError,
  readDraft,
  saveDraft,
  videoDurationValues,
  type Catalog,
  type Draft,
  type Project,
} from '../../../../../../lib/hypit.ts'

function preferred(key: string, options: readonly { profileKey: string }[]): string {
  return options.find((profile) => profile.profileKey === key)?.profileKey ?? options[0]?.profileKey ?? ''
}

export function isPendingTask(draft: Draft): boolean {
  return Boolean(draft.task && ['pending', 'running', 'unknown', 'submitting'].includes(draft.task.status))
}

function reconciledSelection(current: Draft, items: Catalog): Partial<Draft> {
  const vision = current.run ? current.vision : preferred(current.vision, items.visionProfiles)
  const director = current.run ? current.director : preferred(current.director, items.profiles)
  const speech = current.run ? current.speech : preferred(current.speech, items.speech)
  const model = preferred(
    current.model,
    items.policies.map((policy) => policy.profile),
  )
  const policy = items.policies.find((entry) => entry.profile.profileKey === model)
  let videoSeconds = defaultVideoSeconds(policy)
  const allowedDurations = videoDurationValues(policy)
  if (
    current.model === model &&
    current.videoSeconds !== null &&
    (allowedDurations.length === 0 || allowedDurations.includes(current.videoSeconds))
  ) {
    videoSeconds = current.videoSeconds
  }
  const ratio = policy?.aspectRatios.includes(current.ratio) ? current.ratio : ''
  return { vision, director, speech, model, videoSeconds, ratio }
}

export function useDraft(project: Project) {
  const { canWrite, projectId, storageKey, workspaceId } = project
  const [draft, set] = useState<Draft>(initial)
  const [items, update] = useState<Catalog>(emptyCatalog)
  const [busy, setBusy] = useState(true)
  const [notice, show] = useState('')
  const current = useRef(draft)
  current.current = draft

  function patch(next: Partial<Draft>) {
    current.current = { ...current.current, ...next }
    set(current.current)
    saveDraft(project.storageKey, current.current)
  }

  async function action(message: string, task: () => Promise<void>, abortedMessage?: string) {
    setBusy(true)
    show(message)
    try {
      await task()
    } catch (error) {
      if (abortedMessage && isAbortError(error)) show(abortedMessage)
      else show(error instanceof Error ? error.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  async function reload() {
    const list = await catalog(project)
    update(list)
    patch(reconciledSelection(current.current, list))
  }

  useEffect(() => {
    let active = true
    const saved = readDraft(storageKey)
    current.current = saved
    set(saved)
    setBusy(true)
    show('载入项目素材和模型')
    void (async () => {
      try {
        const list = await catalog({ canWrite, projectId, storageKey, workspaceId })
        if (!active) return
        update(list)
        const next = { ...current.current, ...reconciledSelection(current.current, list) }
        current.current = next
        set(next)
        saveDraft(storageKey, next)
        show(saved.run ? '已恢复分析请求，可继续查询' : '')
      } catch (error) {
        if (active) show(error instanceof Error ? error.message : '操作失败')
      } finally {
        if (active) setBusy(false)
      }
    })()
    return () => {
      active = false
    }
  }, [canWrite, projectId, storageKey, workspaceId])

  return { draft, items, busy, notice, patch, action, reload, show }
}

export type DraftController = ReturnType<typeof useDraft>
