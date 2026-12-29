'use client'

import { createContext, useContext } from 'react'

export type BeforeProjectChange = (change: {
  currentProjectId: string
  projectId: string
  href: string
}) => boolean

export const ProjectChange = createContext<BeforeProjectChange | undefined>(undefined)

// 仅供客户端项目导航在 router.push 前调用。整页跳转由 beforeunload 和 pagehide 处理。
export function useBeforeProjectChange() {
  return useContext(ProjectChange)
}

export const ProjectChangeBusy = createContext(false)

export function useProjectChangeBusy(): boolean {
  return useContext(ProjectChangeBusy)
}
