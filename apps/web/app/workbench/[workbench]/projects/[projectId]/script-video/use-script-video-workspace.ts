'use client'

import { useScriptVideoCopyActions } from './use-script-video-copy-actions.ts'
import { useScriptVideoRenderActions } from './use-script-video-render-actions.ts'
import { useScriptVideoState } from './use-script-video-state.ts'

export function useScriptVideoWorkspace(base: string) {
  const controller = useScriptVideoState(base)
  const copyActions = useScriptVideoCopyActions(controller)
  const renderActions = useScriptVideoRenderActions(controller)
  return {
    ...controller,
    ...copyActions,
    ...renderActions,
  }
}

export type ScriptVideoWorkspaceController = ReturnType<typeof useScriptVideoWorkspace>
