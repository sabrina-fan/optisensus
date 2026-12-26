'use client'
import { useEffect, useState, useRef } from 'react'
import { readGenerationPrompt, verifyGenerationPrompt } from './ic-generation-prompt.ts'

type PromptState = { workspaceId: string; kind: string; value?: string; error?: string }

export function useIcGenerationPrompt(workspaceId: string, kind: string) {
  const [loaded, setLoaded] = useState<PromptState>()
  const current = useRef<PromptState | undefined>(undefined)
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const value = await readGenerationPrompt(workspaceId, kind)
        if (!active) return
        const next = { workspaceId, kind, value }
        current.current = next
        setLoaded(next)
      } catch (e) {
        if (active)
          setLoaded({ workspaceId, kind, error: e instanceof Error ? e.message : '系统提示词读取失败' })
      }
    }
    if (workspaceId) void load()
    return () => {
      active = false
      current.current = undefined
    }
  }, [workspaceId, kind])
  const state = loaded?.workspaceId === workspaceId && loaded.kind === kind ? loaded : undefined
  async function verify() {
    if (state?.value === undefined) throw new Error(state?.error ?? '正在读取系统提示词')
    if (current.current !== state) throw new Error('工作空间已切换')
    await verifyGenerationPrompt(workspaceId, kind, state.value)
    if (current.current !== state) throw new Error('工作空间已切换')
  }
  return { value: state?.value, error: state?.error, verify }
}
