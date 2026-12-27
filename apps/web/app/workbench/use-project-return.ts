'use client'

import { useLayoutEffect, useRef } from 'react'
import { asRecord } from '../../lib/identity-client.ts'
import { sha256HexOf } from '../../lib/upload-stream.ts'

const projectLink = 'a[data-resume-project]'

// 同一账号在同一历史条目的同一个作品。链接已包含工作空间和工作台。
function fingerprint(entry: NavigationHistoryEntry, userId: string, link: HTMLAnchorElement) {
  return sha256HexOf(new TextEncoder().encode(JSON.stringify([entry.key, userId, link.href])))
}

function markProject(value?: string) {
  // Next 在初始化时会替换 Navigation API 的条目状态，保留既有 history.state 字段。
  const current = asRecord(window.history.state)
  if (!current) return
  const state = { ...current }
  if (value) state.projectReturn = value
  else delete state.projectReturn
  window.history.replaceState(state, '')
}

function returnedEntry() {
  const { activation, currentEntry } = window.navigation
  if (activation?.navigationType !== 'traverse' || !currentEntry) return null
  return activation.from?.index === currentEntry.index + 1 ? currentEntry : null
}

function restoreProject(list: HTMLElement, userId: string) {
  const marker: unknown = asRecord(window.history.state)?.projectReturn
  if (typeof marker !== 'string') return

  const currentEntry = returnedEntry()
  if (currentEntry && document.activeElement === document.body) {
    for (const link of list.querySelectorAll<HTMLAnchorElement>(projectLink)) {
      if (marker === fingerprint(currentEntry, userId, link)) {
        link.focus({ preventScroll: true })
        return
      }
    }
  }
  markProject()
}

function isPlainClick(event: MouseEvent) {
  return (
    event.isTrusted &&
    !event.defaultPrevented &&
    !event.altKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey
  )
}

function activatedProject(event: MouseEvent, list: HTMLElement) {
  if (event.detail !== 0 || !(event.target instanceof Element)) return null
  const link = event.target.closest<HTMLAnchorElement>(projectLink)
  return link && list.contains(link) && document.activeElement === link ? link : null
}

export function useProjectReturn(userId: string) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const list = ref.current
    if (!list || !window.navigation) return
    restoreProject(list, userId)

    const remember = (event: MouseEvent) => {
      if (!isPlainClick(event)) return
      const link = activatedProject(event, list)
      const entry = window.navigation.currentEntry
      if (entry && link) {
        markProject(fingerprint(entry, userId, link))
      } else if (asRecord(window.history.state)?.projectReturn) {
        markProject()
      }
    }
    // 顶栏和工作空间切换也会结束上一次键盘续开。
    document.addEventListener('click', remember, true)
    return () => document.removeEventListener('click', remember, true)
  }, [userId])
  return ref
}
