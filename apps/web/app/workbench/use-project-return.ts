'use client'

import { useLayoutEffect, useRef } from 'react'
import { asRecord } from '../../lib/identity-client.ts'
import { sha256HexOf } from '../../lib/upload-stream.ts'

const projectLink = 'a[data-resume-project]'

// 同一账号在同一历史条目的同一个作品。链接已包含工作空间和工作台。
function fingerprint(entryKey: string, userId: string, link: HTMLAnchorElement) {
  return sha256HexOf(new TextEncoder().encode(JSON.stringify([entryKey, userId, link.href])))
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

  const entryKey = returnedEntry()?.key
  if (!entryKey || document.activeElement !== document.body) return markProject()

  const events = new AbortController()
  const observer = new MutationObserver(() => restore())
  function stop() {
    observer.disconnect()
    events.abort()
  }
  function cancel() {
    stop()
    if (asRecord(window.history.state)?.projectReturn === marker) markProject()
  }
  const restore = () => {
    if (
      window.navigation.currentEntry?.key !== entryKey ||
      asRecord(window.history.state)?.projectReturn !== marker
    )
      return stop()
    if (document.activeElement !== document.body) return cancel()
    for (const link of list.querySelectorAll<HTMLAnchorElement>(projectLink)) {
      if (marker === fingerprint(entryKey, userId, link)) {
        stop()
        link.focus({ preventScroll: true })
        return
      }
    }
    if (!list.querySelector('[data-resume-loading]')) cancel()
  }

  // 仅等待本页正常载入的授权列表。即使用户移焦后又失焦，也不再接管。
  for (const type of ['focusin', 'pointerdown', 'keydown', 'click']) {
    document.addEventListener(type, cancel, { capture: true, signal: events.signal })
  }
  observer.observe(list, { childList: true, subtree: true })
  restore()
  return stop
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
    const stop = restoreProject(list, userId)

    const remember = (event: MouseEvent) => {
      if (!isPlainClick(event)) return
      const link = activatedProject(event, list)
      const entry = window.navigation.currentEntry
      if (entry && link) {
        markProject(fingerprint(entry.key, userId, link))
      } else if (asRecord(window.history.state)?.projectReturn) {
        markProject()
      }
    }
    // 顶栏和工作空间切换也会结束上一次键盘续开。
    document.addEventListener('click', remember, true)
    return () => {
      stop?.()
      document.removeEventListener('click', remember, true)
    }
  }, [userId])
  return ref
}
