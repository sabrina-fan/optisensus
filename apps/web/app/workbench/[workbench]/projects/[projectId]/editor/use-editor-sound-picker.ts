'use client'
import { useEffect, useRef, useState } from 'react'
import type { BundleResource } from '../../../../../../lib/bundles.ts'

import { materialize, matchSounds, openCues } from './sound-picker.ts'
import type { EditorSoundState } from './use-editor-sound.ts'

export type PickerProps = {
  workspaceId: string
  projectId: string
  state: EditorSoundState
  canWrite: boolean
}
export function useSoundPicker({ workspaceId, projectId, state, canWrite }: PickerProps) {
  const { draft, plan } = state
  const [message, setMessage] = useState('')
  const lock = useRef(false)
  const scope = useRef<AbortSignal | null>(null)
  useEffect(() => {
    setMessage('')
    const controller = new AbortController()
    scope.current = controller.signal
    return () => controller.abort()
  }, [draft, plan, workspaceId, projectId, canWrite, state.loading])
  const cues = openCues(plan, draft)
  const disabled = !canWrite || state.loading || !!state.loadError || !!state.busy || !plan
  async function run(replace?: { item: BundleResource; actionId: string }) {
    if (disabled || lock.current) return ''
    lock.current = true
    const signal = scope.current
    const current = () => signal?.aborted === false
    state.setPicking(true)
    setMessage('')
    try {
      const additions = replace
        ? [(await materialize(workspaceId, projectId, replace.item, current))(replace.actionId)]
        : await matchSounds(workspaceId, projectId, cues, draft, current)
      if (!current()) return '工程已更新，未更改草稿'
      if (!additions.length) {
        setMessage('暂无同类授权声音，保留内置音效。')
        return ''
      }
      state.applySounds(additions)
      return replace ? '已替换草稿动作音效，请保存音效修订' : ''
    } catch {
      const text = '未更改草稿。请检查声音授权和网络后重试。'
      if (current()) setMessage(text)
      return replace ? text : ''
    } finally {
      lock.current = false
      state.setPicking(false)
    }
  }
  return { disabled, run, cues, message }
}
