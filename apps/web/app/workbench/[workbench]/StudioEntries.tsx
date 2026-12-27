'use client'

import type { ReactNode } from 'react'

export function StudioEntries({ children }: { children: ReactNode }) {
  return (
    <div
      onClick={(event) => {
        if (event.detail > 1 && event.target instanceof Element && event.target.closest('a[href]'))
          event.preventDefault()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.repeat && event.target instanceof HTMLAnchorElement)
          event.preventDefault()
      }}
    >
      {children}
    </div>
  )
}
