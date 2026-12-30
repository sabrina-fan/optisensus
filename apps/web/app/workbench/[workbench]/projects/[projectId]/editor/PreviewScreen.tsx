'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { attachFullscreen } from './preview-fullscreen.ts'
import room from './room.module.css'
import styles from './preview-screen.module.css'

export function PreviewScreen({ children, ready }: { children: ReactNode; ready: boolean }) {
  const screen = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (screen.current && button.current) return attachFullscreen(screen.current, button.current)
    return undefined
  }, [])
  return (
    <div ref={screen} className={room.screen + ' ' + styles.screen}>
      {children}
      <button
        type="button"
        ref={button}
        className={styles.toggle}
        aria-label="全屏预览"
        aria-pressed="false"
        title="全屏预览"
        hidden={!ready}
      >
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5" />
          <path d="M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5" />
        </svg>
      </button>
    </div>
  )
}
