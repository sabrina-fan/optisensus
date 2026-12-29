import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: '离线草稿恢复 · Optisensus',
}

export default function DirectorOfflineLayout({ children }: { children: ReactNode }) {
  return <>{children}</>
}
